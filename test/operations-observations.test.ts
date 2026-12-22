import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteModelBudget } from "../backend/src/constraints/infrastructure/sqlite-model-budget.repository.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import {
  WorkerHeartbeat,
  writeOperationEvent,
} from "../backend/src/operations/infrastructure/telemetry.adapter.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const instant = Date.parse("2026-12-01T12:00:00.000Z");
const admin = { authorization: "Bearer admin:fixture-operator" };
const ta = { authorization: "Bearer ta:fixture-ta" };
const noise = "unpublished observation detail";
const iso = (millisecondsAgo = 0) =>
  new Date(instant - millisecondsAgo).toISOString();

describe("operations observations", () => {
  let directory: string;
  let path: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let database: DatabaseSync;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-ops-observations-test-"));
    path = join(directory, "judge.sqlite");
    store = new SqliteLabRepository(path);
    queue = new SqliteSubmissionQueue(path);
    database = new DatabaseSync(path);
    store.seedLab({
      id: "lab-observed",
      classId: "class-observed",
      title: "Fixture lab",
      deadline: new Date(instant + 1000),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
    store.assignTaToClass("fixture-ta", "class-observed");
    app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: path,
      labBudgetCapUsd: 1.25,
      now: () => new Date(instant),
      logger: false,
    });
  });

  afterEach(async () => {
    await app.close();
    database.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("distinguishes settled cost from legacy and active reservations", async () => {
    const budget = () =>
      app.inject({ url: "/ops/labs/lab-observed/budget", headers: ta });
    const absent = await budget();
    expect(absent.statusCode).toBe(200);
    expect(absent.json()).toEqual({
      reserved: 0,
      spent: 0,
      cap: 1.25,
      unsureByReason: {},
    });
    database.exec(`CREATE TABLE model_cost_reservations (
      id INTEGER PRIMARY KEY, lab_id TEXT NOT NULL, month TEXT NOT NULL, cost_micro_usd INTEGER NOT NULL
    ) STRICT`);
    const legacy = database.prepare(
      "INSERT INTO model_cost_reservations (lab_id, month, cost_micro_usd) VALUES (?, '2026-12', ?)",
    );
    legacy.run("lab-observed", 125_000);
    legacy.run("lab-unrelated", 500_000);
    expect((await budget()).json()).toMatchObject({
      reserved: 0.125,
      spent: 0,
    });

    const tracker = new SqliteModelBudget(path);
    try {
      tracker.reserve("lab-observed", "2026-12", 85_000, 1_250_000, 2_000_000);
      const settled = tracker.reserve(
        "lab-observed",
        "2026-12",
        90_000,
        1_250_000,
        2_000_000,
      );
      if (settled === undefined)
        throw new Error("Fixture cost was not reserved");
      tracker.settle(settled, 40_000);
      expect((await budget()).json()).toMatchObject({
        reserved: 0.21,
        spent: 0.04,
      });
      expect(
        (await app.inject({ url: "/ops/overview", headers: admin })).json(),
      ).toMatchObject({ providerSpend: 0.75 });
      expect(
        (
          await app.inject({
            url: "/ops/labs/lab-observed/budget",
            headers: { authorization: "Bearer student:fixture-student" },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            url: "/ops/labs/lab-missing/budget",
            headers: admin,
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      tracker.close();
    }
  });

  it("groups nonpublic uncertainty reasons and excludes inactive decisions", async () => {
    const rules = ["C1", "C2", "C3", "C4"].map((id) => ({
      id,
      text: "Fixture rule",
      deduction: 1,
    }));
    const { id } = queue.enqueue(
      "lab-observed",
      "fixture-student",
      "ops-budget",
      "synthetic source fixture",
      [],
      rules,
    );
    const claim = queue.claim(instant, 1000);
    if (!claim) throw new Error("Fixture job did not queue");
    queue.complete(claim, { verdict: "AC", tests: [] }, [
      {
        constraint: "C1",
        verdict: "unsure",
        method: "model",
        evidence: [],
        reason: "model-timeout",
      },
      {
        constraint: "C2",
        verdict: "unsure",
        method: "model",
        evidence: [],
        reason: "model-unsure",
      },
      { constraint: "C3", verdict: "unsure", method: "model", evidence: [] },
      {
        constraint: "C4",
        verdict: "unsure",
        method: "model",
        evidence: [],
        reason: "model-budget-exhausted",
      },
    ]);
    database
      .prepare(
        "UPDATE review_entries SET decision_json = json_set(decision_json, '$.reason', ?) WHERE submission_id = ? AND constraint_id = 'C2'",
      )
      .run(noise, id);
    database
      .prepare(
        "UPDATE review_entries SET active = 0 WHERE submission_id = ? AND constraint_id = 'C4'",
      )
      .run(id);

    const response = await app.inject({
      url: "/ops/labs/lab-observed/budget",
      headers: ta,
    });
    expect(response.json()).toEqual({
      reserved: 0,
      spent: 0,
      cap: 1.25,
      unsureByReason: { "model-timeout": 1, other: 2 },
    });
    expect(response.body).not.toContain(noise);
  });

  it("marks heartbeat expiry and scopes operator events to the selected trace", async () => {
    const overview = () => app.inject({ url: "/ops/overview", headers: admin });
    expect((await overview()).json()).toMatchObject({
      queueDepth: 0,
      oldestQueuedMs: null,
      workers: [],
      retries: 0,
      judgeErrors: 0,
      alerts: ["Worker không phản hồi"],
    });
    const stale = new WorkerHeartbeat(database);
    stale.pulse(instant - 30_000);
    const fresh = new WorkerHeartbeat(database);
    fresh.pulse(instant - 1000);

    const reclaimed = {
      occurredAt: iso(4000),
      kind: "judge.reclaimed" as const,
      traceId: "trace-selected",
      requestId: null,
      durationMs: null,
    };
    const failed = {
      occurredAt: iso(500),
      kind: "judge.failed" as const,
      traceId: "trace-selected",
      requestId: "fixture-request",
      durationMs: 15,
    };
    const oldest = {
      ...failed,
      occurredAt: iso(25 * 60 * 60_000),
      traceId: "trace-old",
    };
    writeOperationEvent(database, oldest);
    writeOperationEvent(database, reclaimed);
    const noisyFailure = { ...failed, detail: noise };
    writeOperationEvent(database, noisyFailure);
    writeOperationEvent(database, {
      ...failed,
      kind: "judge.completed",
      traceId: "trace-other",
    });

    expect((await overview()).json()).toMatchObject({
      observedAt: iso(),
      // The failed attempt and its reclaim are one retry.
      retries: 1,
      judgeErrors: 1,
      workers: [
        { id: fresh.id, lastSeen: iso(1000), active: true },
        { id: stale.id, lastSeen: iso(30_000), active: false },
      ],
      alerts: ["Có lỗi hạ tầng chấm trong 24 giờ"],
    });
    const selected = await app.inject({
      url: "/ops/events?traceId=trace-selected",
      headers: admin,
    });
    expect(selected.headers["cache-control"]).toBe("no-store");
    expect(selected.json()).toEqual({ items: [failed, reclaimed] });
    expect(selected.body).not.toContain(noise);
    expect(
      (
        await app.inject({
          url: "/ops/events?traceId=missing-trace",
          headers: admin,
        })
      ).json(),
    ).toEqual({ items: [] });
    expect(
      (
        await app.inject({
          url: "/ops/events?traceId=trace-selected&traceId=trace-other",
          headers: admin,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          url: "/ops/events?traceId=bad%20trace",
          headers: admin,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          url: "/ops/events?traceId=trace-selected",
          headers: ta,
        })
      ).statusCode,
    ).toBe(403);
  });
});
