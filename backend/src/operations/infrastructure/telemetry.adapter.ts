import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { HardRuleCheck } from "../../constraints/application/check-constraints.use-case.js";
import type { ModelCallAudit } from "../../constraints/application/model-call-audit.port.js";
import type { ObserveJudgeStep } from "../../judging/application/judge-step.port.js";
import type {
  OperationAttributes,
  OperationEvent,
} from "../domain/operations.model.js";
import type { LogEvent } from "./structured-log.adapter.js";

const attributeTypes: Record<keyof OperationAttributes, "string" | "number"> = {
  labId: "string",
  constraint: "string",
  outcome: "string",
  model: "string",
  providerRequestId: "string",
  inputTokens: "number",
  outputTokens: "number",
  costUsd: "number",
  semantic: "number",
  unsure: "number",
};

// Nothing outside this list reaches storage, whatever a caller passes.
function safeAttributes(event: OperationEvent): string | null {
  const given: Record<string, unknown> = { ...event.attributes };
  const entries = Object.entries(attributeTypes).filter(
    ([name, type]) => typeof given[name] === type,
  );
  return entries.length === 0
    ? null
    : JSON.stringify(
        Object.fromEntries(entries.map(([name]) => [name, given[name]])),
      );
}

export function migrateTelemetry(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS worker_heartbeats (
      id TEXT PRIMARY KEY NOT NULL,
      last_seen INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS operations_events (
      id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL, kind TEXT NOT NULL,
      trace_id TEXT NOT NULL, request_id TEXT, duration_ms INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS operations_events_trace ON operations_events(trace_id, id);
    CREATE INDEX IF NOT EXISTS operations_events_time ON operations_events(occurred_at);
    CREATE TABLE IF NOT EXISTS operations_requests (
      minute INTEGER NOT NULL, route TEXT NOT NULL, status_class INTEGER NOT NULL,
      total INTEGER NOT NULL, PRIMARY KEY (minute, route, status_class)
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS operations_alerts (
      id INTEGER PRIMARY KEY, fired_at TEXT NOT NULL, resolved_at TEXT,
      accepted INTEGER NOT NULL, met INTEGER NOT NULL, trace_ids TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS operations_alerts_open
      ON operations_alerts((1)) WHERE resolved_at IS NULL;
  `);
  const columns = database
    .prepare("PRAGMA table_info(operations_events)")
    .all();
  if (!columns.some((column) => column.name === "attributes"))
    database.exec("ALTER TABLE operations_events ADD COLUMN attributes TEXT");
}

export function writeOperationEvent(
  database: DatabaseSync,
  event: OperationEvent,
): void {
  database
    .prepare(
      "INSERT INTO operations_events(occurred_at, kind, trace_id, request_id, duration_ms, attributes) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      event.occurredAt,
      event.kind,
      event.traceId,
      event.requestId,
      event.durationMs,
      safeAttributes(event),
    );
}

// Telemetry is best effort. A failed write or log never changes a verdict.
export function recordEvent(
  database: DatabaseSync,
  log: LogEvent | undefined,
  event: OperationEvent,
): void {
  try {
    writeOperationEvent(database, event);
    log?.(event);
  } catch {
    console.error("Could not record an operation event");
  }
}

export function createWorkerTelemetry(database: DatabaseSync, log: LogEvent) {
  const record = (
    kind: OperationEvent["kind"],
    traceId: string,
    durationMs: number,
    attributes: OperationAttributes,
  ) =>
    recordEvent(database, log, {
      kind,
      traceId,
      durationMs,
      attributes,
      requestId: null,
      occurredAt: new Date().toISOString(),
    });

  const judgeStep: ObserveJudgeStep = ({
    kind,
    submissionId,
    labId,
    durationMs,
    ...attributes
  }) =>
    record(kind, submissionId, durationMs, {
      ...(labId === null ? {} : { labId }),
      ...attributes,
    });

  return {
    judgeStep,
    hardRules: ({ submissionId, labId, durationMs, outcome }: HardRuleCheck) =>
      record("hard-rules.completed", submissionId, durationMs, {
        labId,
        outcome,
      }),
    modelCall: (call: ModelCallAudit) => {
      if (call.submissionId === null) return;
      record("model.completed", call.submissionId, call.latencyMs, {
        labId: call.labId,
        constraint: call.constraint,
        model: call.model,
        outcome: call.status,
        ...(call.providerRequestId === null
          ? {}
          : { providerRequestId: call.providerRequestId }),
        ...(call.inputTokens === null ? {} : { inputTokens: call.inputTokens }),
        ...(call.outputTokens === null
          ? {}
          : { outputTokens: call.outputTokens }),
        ...(call.costUsd === null ? {} : { costUsd: call.costUsd }),
      });
    },
  };
}

export class WorkerHeartbeat {
  readonly id = randomUUID();

  constructor(private readonly database: DatabaseSync) {}

  pulse(now: number) {
    this.database
      .prepare(
        "INSERT INTO worker_heartbeats VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen",
      )
      .run(this.id, now);
    this.database
      .prepare("DELETE FROM worker_heartbeats WHERE last_seen < ?")
      .run(now - 7 * 24 * 60 * 60_000);
  }
}
