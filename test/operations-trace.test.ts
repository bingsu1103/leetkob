import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createConstraintChecker } from "../backend/src/constraints/application/check-constraints.use-case.js";
import { createConfiguredModel } from "../backend/src/constraints/infrastructure/openai-constraint-model.adapter.js";
import { judgeNextSubmission } from "../backend/src/judging/application/judge-next-submission.use-case.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import type { OperationEvent } from "../backend/src/operations/domain/operations.model.js";
import { createEventLog } from "../backend/src/operations/infrastructure/structured-log.adapter.js";
import {
  createWorkerTelemetry,
  migrateTelemetry,
  writeOperationEvent,
} from "../backend/src/operations/infrastructure/telemetry.adapter.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const admin = { authorization: "Bearer admin:fixture-operator" };
const privateSource = "int main(){ return 0; } // private-fixture-source";

describe("submission trace", () => {
  let directory: string;
  let path: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let database: DatabaseSync;
  let app: ReturnType<typeof buildApp>;
  let lines: string[];

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-trace-"));
    path = join(directory, "judge.sqlite");
    lines = [];
    const log = createEventLog("worker", (line) => lines.push(line));
    store = new SqliteLabRepository(path);
    queue = new SqliteSubmissionQueue(path, undefined, log);
    database = new DatabaseSync(path);
    store.seedLab({
      id: "lab-trace",
      classId: "class-trace",
      title: "Trace fixture",
      statement: "Print a number without sorting.",
      deadline: new Date("2099-01-01T00:00:00Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
      tests: [{ input: "1", expectedOutput: "private-expected-output" }],
      constraints: [
        { id: "ban", text: "Do not use `std::sort`", deduction: 2 },
        { id: "semantic", text: "Use one pass", deduction: 1 },
      ],
    });
    store.enrollStudent("trace-student", "class-trace");
    app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: path,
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

  async function submit() {
    const response = await app.inject({
      url: "/labs/lab-trace/submissions",
      method: "POST",
      headers: {
        authorization: "Bearer student:trace-student",
        "idempotency-key": "trace-key",
      },
      payload: { source: privateSource },
    });
    expect(response.statusCode).toBe(202);
    return response.json<{ id: string }>().id;
  }

  const trace = async (id: string) =>
    (
      await app.inject({ url: `/ops/events?traceId=${id}`, headers: admin })
    ).json<{ items: OperationEvent[] }>().items;

  it("links one submission from HTTP to the stored verdict", async () => {
    const telemetry = createWorkerTelemetry(
      database,
      createEventLog("worker", (line) => lines.push(line)),
    );
    const model = createConfiguredModel({
      databasePath: path,
      audit: telemetry.modelCall,
      env: {
        MODEL_PROVIDER: "openai",
        MODEL_API_KEY: "fixture-private-key",
        MODEL_SPENDING_CAP_USD_PER_LAB: "0.5",
        MODEL_MONTHLY_SPENDING_CAP_USD: "5",
      },
      fetch: () => Promise.resolve(new Response(null, { status: 503 })),
    });
    if (!model) throw new Error("The fixture model was not configured");
    try {
      const id = await submit();
      await judgeNextSubmission(
        queue,
        () => Promise.resolve({ verdict: "AC", tests: [] }),
        createConstraintChecker({
          analyze: () => Promise.resolve([]),
          model: model.check,
          observe: telemetry.hardRules,
        }),
        telemetry.judgeStep,
      );

      const steps = (await trace(id)).reverse();
      expect(steps.map(({ kind }) => kind).sort()).toEqual([
        "constraints.completed",
        "hard-rules.completed",
        "judge.claimed",
        "judge.completed",
        "model.completed",
        "sandbox.completed",
        "submission.received",
      ]);
      for (const step of steps)
        expect(step.durationMs, step.kind).toEqual(expect.any(Number));
      const find = (kind: string) => steps.find((step) => step.kind === kind);
      expect(find("sandbox.completed")?.attributes).toMatchObject({
        labId: "lab-trace",
        outcome: "AC",
      });
      expect(find("model.completed")?.attributes).toMatchObject({
        labId: "lab-trace",
        constraint: "semantic",
        outcome: "provider-error",
        model: expect.any(String) as string,
      });
      expect(find("constraints.completed")?.attributes).toMatchObject({
        semantic: 1,
        unsure: 1,
      });

      const output = JSON.stringify(steps) + lines.join("\n");
      for (const secret of [
        "private-fixture-source",
        "private-expected-output",
        "trace-student",
        "fixture-private-key",
        "Use one pass",
      ])
        expect(output).not.toContain(secret);
      for (const line of lines)
        expect(JSON.parse(line)).toMatchObject({
          time: expect.any(String) as string,
          level: "info",
          service: "worker",
          event: expect.any(String) as string,
          id,
        });
      expect(lines).toHaveLength(6);
    } finally {
      model.close();
    }
  });

  it("records an infrastructure failure under the affected submission", async () => {
    const telemetry = createWorkerTelemetry(
      database,
      createEventLog("worker", (line) => lines.push(line)),
    );
    const id = await submit();
    await expect(
      judgeNextSubmission(
        queue,
        () => Promise.reject(new Error("private sandbox detail")),
        undefined,
        telemetry.judgeStep,
      ),
    ).rejects.toThrow("private sandbox detail");
    expect(await trace(id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "judge.failed", traceId: id }),
      ]),
    );
    const failure = lines.find((line) => line.includes("judge.failed"));
    expect(JSON.parse(failure ?? "{}")).toMatchObject({ level: "error", id });
    expect(lines.join("\n")).not.toContain("private sandbox detail");
  });

  it("keeps judging when telemetry cannot be written", async () => {
    const closed = new DatabaseSync(path);
    closed.close();
    const telemetry = createWorkerTelemetry(closed, () => {
      throw new Error("log sink is unavailable");
    });
    await submit();
    await expect(
      judgeNextSubmission(
        queue,
        () => Promise.resolve({ verdict: "WA", tests: [] }),
        undefined,
        telemetry.judgeStep,
      ),
    ).resolves.toBe(true);
  });

  it("drops attributes outside the allow-list", async () => {
    const unsafe = {
      occurredAt: new Date().toISOString(),
      kind: "model.completed",
      traceId: "trace-attributes",
      requestId: null,
      durationMs: 5,
      attributes: {
        outcome: "ok",
        prompt: "private prompt",
        model: { nested: "private object" },
      },
    } as unknown as OperationEvent;
    writeOperationEvent(database, unsafe);
    expect(await trace("trace-attributes")).toEqual([
      expect.objectContaining({ attributes: { outcome: "ok" } }),
    ]);
  });

  it("upgrades an existing event table without losing history", () => {
    const old = new DatabaseSync(":memory:");
    old.exec(`CREATE TABLE operations_events (
      id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL, kind TEXT NOT NULL,
      trace_id TEXT NOT NULL, request_id TEXT, duration_ms INTEGER
    ) STRICT;
    INSERT INTO operations_events VALUES (1, '2026-12-01T00:00:00.000Z', 'judge.completed', 'old', NULL, 3)`);
    migrateTwice(old);
    expect(
      old.prepare("SELECT trace_id, attributes FROM operations_events").all(),
    ).toEqual([{ trace_id: "old", attributes: null }]);
    old.close();
  });
});

function migrateTwice(database: DatabaseSync) {
  migrateTelemetry(database);
  migrateTelemetry(database);
}
