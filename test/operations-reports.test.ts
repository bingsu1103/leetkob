import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const now = "2026-12-01T12:00:00.000Z";
const commit = "0123456789abcdef0123456789abcdef01234567";
const noise = "unpublished fixture detail";
const admin = { authorization: "Bearer admin:fixture-operator" };
const load = {
  commit,
  attempted: 80,
  accepted: 79,
  distinctReceipts: 79,
  completed: 79,
  retryCount: 1,
  passed: false,
  p95AcceptMs: 91,
  p95QueueMs: 26,
  p95JudgeMs: null,
};
const metrics = {
  pairs: 20,
  passLabels: 10,
  violationLabels: 10,
  wrongful: 0,
  caught: 9,
  recall: 0.9,
  unsure: 2,
  unsureRate: 0.1,
  missing: 0,
};
const cost = { modelCalls: 0, costUsd: 0 };
const evaluation = {
  commit,
  checkerVersion: "0.2.0",
  dataset: "dev-set",
  runAt: now,
  exitCode: 0,
  metrics,
  cost,
};

describe("operations report projections", () => {
  let directory: string;
  let reportDir: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-ops-reports-test-"));
    reportDir = join(directory, "reports");
    mkdirSync(reportDir);
    const database = join(directory, "judge.sqlite");
    store = new SqliteLabRepository(database);
    queue = new SqliteSubmissionQueue(database);
    app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: database,
      operationsReportDirectory: reportDir,
      now: () => new Date(now),
      logger: false,
    });
  });

  afterEach(async () => {
    await app.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function write(name: string, report: unknown) {
    writeFileSync(join(reportDir, name), JSON.stringify(report));
  }

  const read = (kind: string) =>
    app.inject({ url: `/ops/reports/${kind}`, headers: admin });

  it("allows operators and returns a private load report with typed stage timings", async () => {
    write("baseline.json", {
      ...load,
      source: noise,
      environment: {
        observedAt: now,
        workingTreeDirty: true,
        node: "22.23.5",
        platform: "linux",
        cpuCount: 4,
        serverPath: noise,
        sandboxImageId: { secret: noise },
      },
      finalVerdicts: {
        AC: 78,
        WA: 1,
        hiddenInput: noise,
        CE: { privateSource: noise },
      },
    });
    const url = "/ops/reports/load";
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          url,
          headers: { authorization: "Bearer ta:fixture-ta" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url,
          headers: { authorization: "Bearer student:fixture-student" },
        })
      ).statusCode,
    ).toBe(403);
    expect((await read("unlisted")).statusCode).toBe(404);

    const result = await read("load");
    expect(result.statusCode).toBe(200);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.json()).toEqual({
      items: [
        {
          id: "baseline.json",
          ...load,
          environment: {
            observedAt: now,
            workingTreeDirty: true,
            node: "22.23.5",
            platform: "linux",
            cpuCount: 4,
          },
          finalVerdicts: { AC: 78, WA: 1 },
        },
      ],
    });
    expect(result.body).not.toContain(noise);
  });

  it("ignores unrecognized filenames, malformed files, symlinks and oversized reports", async () => {
    write("unrecognized.json", load);
    writeFileSync(join(reportDir, "baseline.json"), "{ malformed");
    write("worker-restart.json", [{ ...load }]);
    expect((await read("load")).json()).toEqual({ items: [] });

    const elsewhere = join(directory, "external-fixture.json");
    writeFileSync(elsewhere, JSON.stringify(load));
    rmSync(join(reportDir, "baseline.json"));
    symlinkSync(elsewhere, join(reportDir, "baseline.json"));
    write("worker-restart.json", { ...load, attempted: "80" });
    expect((await read("load")).json()).toEqual({ items: [] });

    write("worker-restart.json", {
      ...load,
      unrelated: "x".repeat(1024 * 1024),
    });
    expect((await read("load")).json()).toEqual({ items: [] });
    rmSync(join(reportDir, "baseline.json"));
    mkdirSync(join(reportDir, "baseline.json"));
    expect((await read("load")).json()).toEqual({ items: [] });
  });

  it("serves success and failure eval summaries with per-run costs and no raw diagnostics", async () => {
    const bounds = { min: 0.9, max: 1 };
    const unsure = { min: 0, max: 0.1 };
    const runs = [11, 12, 13].map((hour) => ({
      runAt: `2026-12-01T${hour}:00:00.000Z`,
      exitCode: 0,
      metrics,
      cost,
    }));
    write("eval-dev-set.json", {
      ...evaluation,
      metrics: { ...metrics, missedPairs: [noise] },
      cost: { ...cost, providerRequestId: noise },
      repeatSummary: {
        changedPairs: 2,
        recallRange: { ...bounds, samples: [noise] },
        unsureRateRange: { ...unsure, rawLog: noise },
        runs: [
          ...runs.map((run) => ({
            ...run,
            metrics: { ...metrics, evidence: [noise] },
            cost: { ...cost, secret: noise },
          })),
          { ...runs[0], runAt: "2026-12-01T14:00:00.000Z", rawLog: noise },
        ],
      },
      stderr: noise,
    });
    const broken = {
      ...evaluation,
      commit: "a".repeat(40),
      dataset: "eval-cases",
      exitCode: 2,
      metrics: null,
      cost: null,
      failure: "predictions-invalid",
    };
    write("eval-extra.json", { ...broken, predictions: [{ source: noise }] });

    const response = await read("eval");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [
        {
          id: "eval-dev-set.json",
          ...evaluation,
          repeatSummary: {
            changedPairs: 2,
            recallRange: bounds,
            unsureRateRange: unsure,
            runs,
          },
        },
        { id: "eval-extra.json", ...broken },
      ],
    });
    expect(response.body).not.toContain(noise);
  });

  it("keeps a backup-only report distinct from a verified restore", async () => {
    write("recovery.json", { backupAt: now, snapshotPath: noise });
    expect((await read("recovery")).json()).toEqual({
      items: [
        {
          id: "recovery.json",
          backupAt: now,
          restoreCheckedAt: null,
          integrity: null,
          migrationVersion: null,
          sampleChecks: null,
        },
      ],
    });
    const verified = {
      backupAt: now,
      restoreCheckedAt: "2026-12-01T12:01:00.000Z",
      integrity: "ok",
      migrationVersion: 1,
      sampleChecks: {
        classes: 1,
        submissions: 2,
        gradeRevisions: 1,
        appeals: null,
      },
    };
    write("recovery.json", {
      ...verified,
      sampleChecks: { ...verified.sampleChecks, privateRows: [noise] },
      snapshotPath: noise,
    });
    const response = await read("recovery");
    expect(response.json()).toEqual({
      items: [{ id: "recovery.json", ...verified }],
    });
    expect(response.body).not.toContain(noise);
    write("recovery.json", { ...verified, backupAt: "unknown time" });
    expect((await read("recovery")).json()).toEqual({ items: [] });
  });

  it("rejects a successful eval when nested metric and cost values have the wrong shape", async () => {
    write("eval-dev-set.json", {
      ...evaluation,
      metrics: { ...metrics, pairs: noise },
      cost: { modelCalls: 0, costUsd: noise },
    });
    write("eval-extra.json", { ...evaluation, metrics: [] });

    const response = await read("eval");
    expect(response.body).not.toContain(noise);
    expect(response.json()).toEqual({ items: [] });
  });
});
