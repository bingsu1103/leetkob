import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import type { SloReport } from "../backend/src/operations/domain/slo.policy.js";
import { WatchJudgingSlo } from "../backend/src/operations/application/watch-judging-slo.use-case.js";
import { SqliteSloRepository } from "../backend/src/operations/infrastructure/sqlite-slo.repository.js";
import { writeOperationEvent } from "../backend/src/operations/infrastructure/telemetry.adapter.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const start = Date.parse("2026-12-22T12:00:00.000Z");
const minute = 60_000;

describe("judging SLO", () => {
  let directory: string;
  let path: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let database: DatabaseSync;
  let clock: number;
  let sequence: number;
  let lines: string[];
  let watch: WatchJudgingSlo;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-slo-"));
    path = join(directory, "judge.sqlite");
    store = new SqliteLabRepository(path);
    queue = new SqliteSubmissionQueue(path);
    database = new DatabaseSync(path);
    clock = start;
    sequence = 0;
    lines = [];
    watch = new WatchJudgingSlo(
      new SqliteSloRepository(database),
      () => new Date(clock),
      (level, event, id, fields) =>
        lines.push(JSON.stringify({ level, event, id, ...fields })),
    );
  });

  afterEach(() => {
    database.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function submission(submittedAt: number, verdictAfter?: number) {
    sequence += 1;
    const { id } = queue.enqueue(
      "lab-slo",
      `student-${sequence}`,
      "key",
      "synthetic",
      [],
      [],
      "",
      undefined,
      submittedAt,
    );
    if (verdictAfter !== undefined)
      writeOperationEvent(database, {
        kind: "judge.completed",
        traceId: id,
        requestId: null,
        durationMs: 10,
        occurredAt: new Date(submittedAt + verdictAfter).toISOString(),
      });
    return id;
  }

  it("treats an empty cohort as no data", () => {
    expect(watch.execute()).toMatchObject({
      slo: { accepted: 0, met: 0, ratio: null },
      items: [],
    });
    expect(lines).toEqual([]);
  });

  it("includes both the 60 second limit and the 95 percent objective", () => {
    for (let index = 0; index < 19; index += 1)
      submission(start - 5 * minute, minute);
    submission(start - 5 * minute, minute + 1);
    expect(watch.execute()).toMatchObject({
      slo: { accepted: 20, met: 19, ratio: 0.95 },
      items: [],
    });
    submission(start - 5 * minute, minute + 1);
    expect(watch.execute().items).toHaveLength(1);
  });

  it("counts only submissions accepted between 16 minutes and 1 minute ago", () => {
    submission(start - 16 * minute - 1);
    submission(start - minute + 1);
    expect(watch.execute().slo.accepted).toBe(0);
    submission(start - 16 * minute);
    submission(start - minute);
    expect(watch.execute().slo.accepted).toBe(2);
  });

  it("fires once for missing verdicts, links traces and resolves on recovery", () => {
    const missing = submission(start - 2 * minute);
    watch.execute();
    clock += minute;
    const open = watch.execute().items;
    expect(open).toEqual([
      {
        id: 1,
        firedAt: "2026-12-22T12:00:00.000Z",
        resolvedAt: null,
        accepted: 1,
        met: 0,
        traceIds: [missing],
      },
    ]);

    clock = start + 20 * minute;
    expect(watch.execute().items[0]?.resolvedAt).toBeNull();
    submission(clock - 2 * minute, 1000);
    expect(watch.execute().items[0]?.resolvedAt).toBe(
      "2026-12-22T12:20:00.000Z",
    );
    expect(lines.map((line) => JSON.parse(line) as object)).toEqual([
      {
        level: "error",
        event: "slo.fired",
        id: "alert-1",
        accepted: 1,
        met: 0,
        traceIds: missing,
      },
      {
        level: "info",
        event: "slo.resolved",
        id: "alert-1",
        accepted: 1,
        met: 1,
      },
    ]);

    submission(clock - 2 * minute);
    submission(clock - 2 * minute);
    expect(watch.execute().items.map(({ id }) => id)).toEqual([2, 1]);
  });

  it("evaluates on a timer in the API, so a stopped worker still alerts", async () => {
    submission(start - 2 * minute);
    const app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: path,
      now: () => new Date(clock),
      sloIntervalMs: 10,
    });
    const admin = { authorization: "Bearer admin:fixture-operator" };
    try {
      await vi.waitFor(() =>
        expect(
          database.prepare("SELECT COUNT(*) AS n FROM operations_alerts").get(),
        ).toEqual({ n: 1 }),
      );
      const alerts = await app.inject({ url: "/ops/alerts", headers: admin });
      expect(alerts.json<SloReport>().items).toHaveLength(1);
      expect(
        (await app.inject({ url: "/ops/overview", headers: admin })).json(),
      ).toMatchObject({
        alerts: expect.arrayContaining([
          "Dưới 95% bài có kết quả trong 60 giây",
        ]) as string[],
      });
      expect(
        (
          await app.inject({
            url: "/ops/alerts",
            headers: { authorization: "Bearer student:fixture" },
          })
        ).statusCode,
      ).toBe(403);
    } finally {
      await app.close();
    }
  });
});
