import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { OperationEvent } from "../domain/operations.model.js";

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
  `);
}

export function writeOperationEvent(
  database: DatabaseSync,
  event: OperationEvent,
): void {
  database
    .prepare(
      "INSERT INTO operations_events(occurred_at, kind, trace_id, request_id, duration_ms) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      event.occurredAt,
      event.kind,
      event.traceId,
      event.requestId,
      event.durationMs,
    );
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
