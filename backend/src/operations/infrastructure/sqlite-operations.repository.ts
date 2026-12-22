import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type { OperationsReadModel } from "../application/read-operations.use-case.js";
import { SqliteMetricsRepository } from "./sqlite-metrics.repository.js";
import type {
  MetricsWindow,
  OperationAttributes,
  OperationEvent,
  OperationsReportKind,
} from "../domain/operations.model.js";

const reportNames: Record<OperationsReportKind, string[]> = {
  load: ["baseline.json", "worker-restart.json"],
  eval: ["eval-dev-set.json", "eval-extra.json"],
  recovery: ["recovery.json"],
};
function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function scalars(value: unknown, keys: readonly string[]) {
  const fields = record(value);
  return Object.fromEntries(
    keys.flatMap((key) => {
      const entry = fields?.[key];
      return entry === null ||
        typeof entry === "boolean" ||
        (typeof entry === "number" && Number.isFinite(entry)) ||
        (typeof entry === "string" && entry.length <= 250)
        ? [[key, entry]]
        : [];
    }),
  );
}

function amount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function date(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 32 &&
    Number.isFinite(Date.parse(value))
  );
}

function evaluationMetrics(value: unknown) {
  const fields = record(value);
  const keys = [
    "pairs",
    "passLabels",
    "violationLabels",
    "wrongful",
    "caught",
    "unsure",
    "missing",
  ];
  if (
    !fields ||
    !keys.every(
      (key) => amount(fields[key]) && Number.isSafeInteger(fields[key]),
    ) ||
    !amount(fields.recall) ||
    fields.recall > 1 ||
    !amount(fields.unsureRate) ||
    fields.unsureRate > 1
  )
    return null;
  return scalars(fields, [...keys, "recall", "unsureRate"]);
}

function evaluationCost(value: unknown) {
  const fields = record(value);
  return fields &&
    amount(fields.modelCalls) &&
    Number.isSafeInteger(fields.modelCalls) &&
    amount(fields.costUsd)
    ? { modelCalls: fields.modelCalls, costUsd: fields.costUsd }
    : null;
}

function evaluationRange(value: unknown) {
  const range = record(value);
  return range &&
    amount(range.min) &&
    amount(range.max) &&
    range.min <= range.max &&
    range.max <= 1
    ? { min: range.min, max: range.max }
    : null;
}

function evaluationRun(fields: Record<string, unknown>) {
  const { exitCode, runAt, failure } = fields;
  if (!date(runAt) || (exitCode !== 0 && exitCode !== 1 && exitCode !== 2))
    return undefined;
  const metrics = evaluationMetrics(fields.metrics);
  const cost = evaluationCost(fields.cost);
  if (exitCode !== 2 && (!metrics || !cost)) return undefined;
  const failureCode =
    typeof failure === "string" &&
    /^(checker-failed|predictions-invalid|cost-audit-invalid|scorer-input-invalid|score-summary-invalid)$/.test(
      failure,
    )
      ? failure
      : undefined;
  return {
    runAt,
    exitCode,
    metrics,
    cost,
    ...(failureCode ? { failure: failureCode } : {}),
  };
}

function summary(
  kind: OperationsReportKind,
  value: unknown,
): object | undefined {
  const fields = record(value);
  if (!fields) return undefined;
  if (kind === "recovery") {
    if (!date(fields.backupAt)) return undefined;
    return {
      backupAt: fields.backupAt,
      restoreCheckedAt: date(fields.restoreCheckedAt)
        ? fields.restoreCheckedAt
        : null,
      integrity:
        fields.integrity === "ok" ||
        fields.integrity === "failed" ||
        fields.integrity === "invalid-manifest"
          ? fields.integrity
          : null,
      migrationVersion: amount(fields.migrationVersion)
        ? fields.migrationVersion
        : null,
      sampleChecks: record(fields.sampleChecks)
        ? scalars(fields.sampleChecks, [
            "classes",
            "submissions",
            "gradeRevisions",
            "appeals",
          ])
        : null,
    };
  }

  if (
    typeof fields.commit !== "string" ||
    !/^[a-f0-9]{7,64}$/.test(fields.commit)
  )
    return undefined;
  if (kind === "load") {
    if (
      !amount(fields.attempted) ||
      !amount(fields.accepted) ||
      !amount(fields.distinctReceipts) ||
      !amount(fields.completed) ||
      !amount(fields.retryCount) ||
      typeof fields.passed !== "boolean"
    )
      return undefined;
    return {
      ...scalars(fields, [
        "commit",
        "attempted",
        "accepted",
        "distinctReceipts",
        "completed",
        "retryCount",
        "passed",
      ]),
      p95AcceptMs: amount(fields.p95AcceptMs) ? fields.p95AcceptMs : null,
      p95QueueMs: amount(fields.p95QueueMs) ? fields.p95QueueMs : null,
      p95JudgeMs: amount(fields.p95JudgeMs) ? fields.p95JudgeMs : null,
      environment: scalars(fields.environment, [
        "observedAt",
        "platform",
        "architecture",
        "osRelease",
        "node",
        "cpu",
        "cpuCount",
        "memoryBytes",
        "sandboxImage",
        "sandboxImageId",
        "workerCount",
        "leaseMs",
        "modelOff",
        "restartWorker",
        "workingTreeDirty",
      ]),
      finalVerdicts: scalars(fields.finalVerdicts, [
        "AC",
        "WA",
        "TLE",
        "MLE",
        "RE",
        "CE",
      ]),
    };
  }

  const run = evaluationRun(fields);
  if (
    !run ||
    typeof fields.checkerVersion !== "string" ||
    !/^[a-zA-Z0-9.+_-]{1,80}$/.test(fields.checkerVersion) ||
    typeof fields.dataset !== "string" ||
    !/^[a-zA-Z0-9._-]{1,80}$/.test(fields.dataset)
  )
    return undefined;

  const repeat = record(fields.repeatSummary);
  const repeatSummary = repeat && {
    changedPairs: amount(repeat.changedPairs) ? repeat.changedPairs : null,
    recallRange: evaluationRange(repeat.recallRange),
    unsureRateRange: evaluationRange(repeat.unsureRateRange),
    runs: Array.isArray(repeat.runs)
      ? repeat.runs.slice(0, 3).flatMap((entry: unknown) => {
          const row = record(entry);
          const checked = row && evaluationRun(row);
          return checked ? [checked] : [];
        })
      : [],
  };
  return {
    commit: fields.commit,
    checkerVersion: fields.checkerVersion,
    dataset: fields.dataset,
    ...run,
    ...(repeatSummary ? { repeatSummary } : {}),
  };
}

export class SqliteOperationsRepository implements OperationsReadModel {
  constructor(
    private readonly database: DatabaseSync,
    private readonly capUsd: number,
    private readonly reportDir: string,
    private readonly staleWorkerMs = 30_000,
    private readonly queueAlertMs = 120_000,
    private readonly flushRequests: () => void = () => undefined,
  ) {}

  metrics(window: MetricsWindow) {
    this.flushRequests();
    return new SqliteMetricsRepository(this.database, (labId) => ({
      ...this.cost(labId),
      cap: this.capUsd,
    })).read(window);
  }

  overview(now: Date) {
    const queue = this.database
      .prepare(
        "SELECT COUNT(*) AS depth, MIN(submitted_at) AS oldest FROM submissions WHERE result IS NULL",
      )
      .get() as { depth: number; oldest: number | null };
    const oldestQueuedMs =
      queue.oldest === null ? null : Math.max(0, now.getTime() - queue.oldest);
    const workers = (
      this.database
        .prepare(
          "SELECT id, last_seen AS lastSeen FROM worker_heartbeats ORDER BY last_seen DESC",
        )
        .all() as unknown as { id: string; lastSeen: number }[]
    ).map((worker) => ({
      id: worker.id,
      active: now.getTime() - worker.lastSeen < this.staleWorkerMs,
      lastSeen: new Date(worker.lastSeen).toISOString(),
    }));
    const stats = this.database
      .prepare(
        `
      SELECT COALESCE(SUM(CASE WHEN kind = 'judge.reclaimed' THEN 1 ELSE 0 END),0) AS retries,
        COALESCE(SUM(CASE WHEN kind = 'judge.failed' THEN 1 ELSE 0 END),0) AS judgeErrors
      FROM operations_events WHERE occurred_at >= ?
    `,
      )
      .get(new Date(now.getTime() - 24 * 60 * 60_000).toISOString()) as {
      retries: number;
      judgeErrors: number;
    };
    const alerts: string[] = [];
    if (!workers.some((worker) => worker.active))
      alerts.push("Worker không phản hồi");
    if (oldestQueuedMs !== null && oldestQueuedMs >= this.queueAlertMs)
      alerts.push("Bài đang chờ quá ngưỡng");
    if (stats.judgeErrors > 0) alerts.push("Có lỗi hạ tầng chấm trong 24 giờ");
    if (
      this.database
        .prepare("SELECT 1 FROM operations_alerts WHERE resolved_at IS NULL")
        .get()
    )
      alerts.push("Dưới 95% bài có kết quả trong 60 giây");
    const { spent, reserved } = this.cost(null);
    return {
      observedAt: now.toISOString(),
      queueDepth: queue.depth,
      oldestQueuedMs,
      workers,
      ...stats,
      providerSpend: spent + reserved,
      alerts,
    };
  }

  budget(labId: string) {
    const reasonRows = this.database
      .prepare(
        `
      SELECT json_extract(r.decision_json, '$.reason') AS reason, COUNT(*) AS total
      FROM review_entries r JOIN submissions s ON s.id = r.submission_id
      WHERE s.lab_id = ? AND r.active = 1 AND r.verdict = 'unsure'
      GROUP BY reason
    `,
      )
      .all(labId) as unknown as { reason: string | null; total: number }[];
    const safeReasons = new Set([
      "model-budget-exhausted",
      "model-timeout",
      "model-provider-error",
      "invalid-model-response",
      "invalid-model-evidence",
      "model-input-too-large",
      "missing-model-context",
    ]);
    const unsureByReason: Record<string, number> = {};
    for (const { reason, total } of reasonRows) {
      const name = reason && safeReasons.has(reason) ? reason : "other";
      unsureByReason[name] = (unsureByReason[name] ?? 0) + total;
    }
    return { ...this.cost(labId), cap: this.capUsd, unsureByReason };
  }

  events(traceId: string | null) {
    // The receipt is recorded when the response ends, so an idle worker can claim
    // the job first. The first receipt still starts the trace.
    const rows = this.database
      .prepare(
        `
      SELECT occurred_at AS occurredAt, kind, trace_id AS traceId, request_id AS requestId, duration_ms AS durationMs, attributes
      FROM operations_events WHERE (? IS NULL OR trace_id = ?)
      ORDER BY id = (
        SELECT MIN(id) FROM operations_events WHERE trace_id = ? AND kind = 'submission.received'
      ), id DESC LIMIT 100
    `,
      )
      .all(traceId, traceId, traceId) as unknown as (Omit<
      OperationEvent,
      "attributes"
    > & { attributes: string | null })[];
    return rows.map(({ attributes, ...event }) => ({
      ...event,
      ...(attributes === null
        ? {}
        : { attributes: JSON.parse(attributes) as OperationAttributes }),
    }));
  }

  reports(kind: OperationsReportKind): object[] {
    return reportNames[kind].flatMap((filename) => {
      const path = join(this.reportDir, filename);
      try {
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > 1024 * 1024) return [];
        const projected = summary(
          kind,
          JSON.parse(readFileSync(path, "utf8")) as unknown,
        );
        return projected ? [{ id: filename, ...projected }] : [];
      } catch {
        return [];
      }
    });
  }

  private cost(labId: string | null) {
    const exists = this.database
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name = 'model_cost_reservations'",
      )
      .get();
    if (!exists) return { spent: 0, reserved: 0 };
    const columns = this.database
      .prepare("PRAGMA table_info(model_cost_reservations)")
      .all();
    const hasState = columns.some((column) => column.name === "settled");
    const spentQuery = hasState
      ? "CASE WHEN settled = 1 THEN cost_micro_usd ELSE 0 END"
      : "0";
    const remainingQuery = hasState
      ? "CASE WHEN settled = 1 THEN 0 ELSE cost_micro_usd END"
      : "cost_micro_usd";
    const result = this.database
      .prepare(
        `
      SELECT COALESCE(SUM(${spentQuery}),0) AS spent, COALESCE(SUM(${remainingQuery}),0) AS reserved
      FROM model_cost_reservations WHERE (? IS NULL OR lab_id = ?)
    `,
      )
      .get(labId, labId) as { spent: number; reserved: number };
    return {
      spent: result.spent / 1_000_000,
      reserved: result.reserved / 1_000_000,
    };
  }
}
