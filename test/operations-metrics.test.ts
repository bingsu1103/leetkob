import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteModelBudget } from "../backend/src/constraints/infrastructure/sqlite-model-budget.repository.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import type { OperationsMetrics } from "../backend/src/operations/domain/operations.model.js";
import { writeOperationEvent } from "../backend/src/operations/infrastructure/telemetry.adapter.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const instant = Date.parse("2026-12-22T12:00:00.000Z");
const admin = { authorization: "Bearer admin:fixture-operator" };
const at = (millisecondsAgo: number) =>
  new Date(instant - millisecondsAgo).toISOString();

describe("operations metrics", () => {
  let directory: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let database: DatabaseSync;
  let app: ReturnType<typeof buildApp>;
  let path: string;
  let lines: string[];

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-metrics-"));
    path = join(directory, "judge.sqlite");
    lines = [];
    store = new SqliteLabRepository(path);
    queue = new SqliteSubmissionQueue(path);
    database = new DatabaseSync(path);
    store.seedLab({
      id: "lab-metrics",
      classId: "class-metrics",
      title: "Metrics fixture",
      deadline: new Date(instant + 60_000),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
    app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: path,
      labBudgetCapUsd: 0.5,
      now: () => new Date(instant),
      writeLog: (line) => lines.push(line),
    });
  });

  afterEach(async () => {
    await app.close();
    database.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const metrics = (query = "") =>
    app.inject({ url: `/ops/metrics${query}`, headers: admin });

  function enqueue(student: string, key: string, submittedAgo: number) {
    return queue.enqueue(
      "lab-metrics",
      student,
      key,
      "synthetic",
      [],
      [],
      "",
      undefined,
      instant - submittedAgo,
    ).id;
  }

  it("reports empty data as unknown rather than as a perfect score", async () => {
    const response = await metrics();
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({
      from: at(60 * 60_000),
      to: at(0),
      judging: { completed: 0, failed: 0, p50Ms: null, p95Ms: null },
      model: { calls: 0, p95Ms: null, costUsd: 0, models: [] },
      semantic: { decisions: 0, unsure: 0, unsureRate: null },
      labs: [],
    });
  });

  it("counts requests and server errors by minute without recording paths", async () => {
    await app.inject({ url: "/labs/private-lab-name" });
    await app.inject({ url: "/unknown/private-student-name" });
    const { requests } = (await metrics()).json<OperationsMetrics>();
    expect(requests).toMatchObject({
      total: 2,
      clientErrors: 2,
      serverErrors: 0,
    });
    expect(requests.perMinute).toEqual([
      { minute: at(0), total: 2, clientErrors: 2, serverErrors: 0 },
    ]);
    const stored = JSON.stringify(
      database.prepare("SELECT * FROM operations_requests").all(),
    );
    const logs = lines.join("\n");
    for (const output of [stored, logs]) {
      expect(output).not.toContain("private-lab-name");
      expect(output).not.toContain("private-student-name");
    }
    expect(stored).toContain("unmatched");
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
      level: "info",
      service: "api",
      event: "http.request",
      id: expect.any(String) as string,
      status: 401,
      durationMs: expect.any(Number) as number,
    });
  });

  it("reconciles a run by lab, including duplicates, model use and spend", async () => {
    const first = enqueue("student-1", "a", 50_000);
    const second = enqueue("student-2", "a", 40_000);
    enqueue("student-2", "b", 30_000);
    enqueue("student-3", "a", 2 * 60 * 60_000);
    for (let judged = 0; judged < 2; judged += 1) {
      const claim = queue.claim(instant, 1000);
      if (!claim) throw new Error("Fixture job did not queue");
      queue.complete(claim, { verdict: "AC", tests: [] });
    }
    // Replace wall-clock events with fixed durations, including one duplicate.
    database.exec("DELETE FROM operations_events");
    for (const [traceId, durationMs] of [
      [first, 100],
      [first, 100],
      [second, 300],
    ] as const)
      writeOperationEvent(database, {
        kind: "judge.completed",
        traceId,
        durationMs,
        occurredAt: at(1000),
        requestId: null,
        attributes: { labId: "lab-metrics", outcome: "AC" },
      });
    for (const [traceId, outcome, durationMs] of [
      [first, "ok", 900],
      [first, "timeout", 20_000],
      [second, "provider-error", 50],
      [second, "budget-exhausted", 0],
    ] as const)
      writeOperationEvent(database, {
        kind: "model.completed",
        traceId,
        durationMs,
        occurredAt: at(1000),
        requestId: null,
        attributes: {
          labId: "lab-metrics",
          outcome,
          model: "fixture-model",
          ...(outcome === "ok"
            ? { inputTokens: 120, outputTokens: 30, costUsd: 0.002 }
            : {}),
        },
      });
    writeOperationEvent(database, {
      kind: "constraints.completed",
      traceId: first,
      durationMs: 5,
      occurredAt: at(1000),
      requestId: null,
      attributes: { labId: "lab-metrics", semantic: 4, unsure: 1 },
    });
    const budget = new SqliteModelBudget(path);
    budget.settle(
      budget.reserve("lab-metrics", "2026-12", 9000, 500_000, 5_000_000) ?? 0,
      2000,
    );
    budget.close();

    expect((await metrics()).json()).toMatchObject({
      judging: { completed: 3, failed: 0, p50Ms: 100, p95Ms: 300 },
      model: {
        calls: 3,
        errors: 1,
        timeouts: 1,
        budgetExhausted: 1,
        p50Ms: 900,
        p95Ms: 20_000,
        inputTokens: 120,
        outputTokens: 30,
        costUsd: 0.002,
        models: ["fixture-model"],
      },
      semantic: { decisions: 4, unsure: 1, unsureRate: 0.25 },
      labs: [
        {
          labId: "lab-metrics",
          accepted: 3,
          students: 2,
          final: 2,
          duplicateSubmissions: 1,
          duplicateFinals: 1,
          reclaims: 0,
          firstAcceptedAt: at(50_000),
          lastAcceptedAt: at(30_000),
          lastCompletedAt: at(1000),
          drainMs: null,
          modelSubmissions: 2,
          modelCalls: 3,
          runCostUsd: 0.002,
          spent: 0.002,
          reserved: 0,
          cap: 0.5,
        },
      ],
    });
  });

  it("times the drain of a complete run and counts reclaimed jobs", async () => {
    const ids = [
      enqueue("student-1", "a", 50_000),
      enqueue("student-2", "a", 45_000),
    ];
    for (let judged = 0; judged < ids.length; judged += 1) {
      const claim = queue.claim(instant, 1000);
      if (!claim) throw new Error("Fixture job did not queue");
      queue.complete(claim, { verdict: "AC", tests: [] });
    }
    database.exec("DELETE FROM operations_events");
    const event = (
      kind: "judge.reclaimed" | "judge.completed",
      traceId: string,
      ago: number,
    ) =>
      writeOperationEvent(database, {
        kind,
        traceId,
        durationMs: 10,
        occurredAt: at(ago),
        requestId: null,
        attributes: { labId: "lab-metrics" },
      });
    event("judge.reclaimed", ids[1] ?? "", 30_000);
    event("judge.completed", ids[0] ?? "", 20_000);
    event("judge.completed", ids[1] ?? "", 5000);

    expect((await metrics()).json<OperationsMetrics>().labs).toMatchObject([
      {
        accepted: 2,
        final: 2,
        duplicateSubmissions: 0,
        duplicateFinals: 0,
        reclaims: 1,
        firstAcceptedAt: at(50_000),
        lastAcceptedAt: at(45_000),
        lastCompletedAt: at(5000),
        drainMs: 45_000,
      },
    ]);
  });

  it("lists the receipt first when the worker claims before the response ends", async () => {
    const event = (
      kind: "submission.received" | "judge.claimed" | "judge.completed",
      ago: number,
    ) =>
      writeOperationEvent(database, {
        kind,
        traceId: "raced",
        durationMs: 5,
        occurredAt: at(ago),
        requestId: null,
      });
    event("judge.claimed", 3000);
    event("submission.received", 2990);
    event("judge.completed", 1000);
    // An idempotent replay later must stay where it happened.
    event("submission.received", 500);
    const { items } = (
      await app.inject({ url: "/ops/events?traceId=raced", headers: admin })
    ).json<{ items: { kind: string }[] }>();
    expect(items.map(({ kind }) => kind)).toEqual([
      "submission.received",
      "judge.completed",
      "judge.claimed",
      "submission.received",
    ]);
  });

  it("limits the window and rejects malformed ranges", async () => {
    writeOperationEvent(database, {
      kind: "judge.completed",
      traceId: "older",
      durationMs: 5,
      occurredAt: at(90 * 60_000),
      requestId: null,
    });
    const range = `?from=${at(2 * 60 * 60_000)}&to=${at(60 * 60_000)}`;
    expect((await metrics(range)).json()).toMatchObject({
      judging: { completed: 1 },
    });
    expect((await metrics()).json()).toMatchObject({
      judging: { completed: 0 },
    });
    for (const query of [
      "?from=yesterday",
      `?from=${at(0)}&to=${at(1000)}`,
      `?from=${at(8 * 24 * 60 * 60_000)}`,
      `?from=${at(1000)}&from=${at(2000)}`,
    ])
      expect((await metrics(query)).statusCode, query).toBe(400);
    expect(
      (
        await app.inject({
          url: "/ops/metrics",
          headers: { authorization: "Bearer ta:fixture-ta" },
        })
      ).statusCode,
    ).toBe(403);
  });
});
