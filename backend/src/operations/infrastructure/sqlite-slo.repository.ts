import type { DatabaseSync } from "node:sqlite";

import type { SloRepository } from "../application/watch-judging-slo.use-case.js";
import type { SloAlert, SloCohort } from "../domain/slo.policy.js";

const MAX_TRACES = 20;

export class SqliteSloRepository implements SloRepository {
  constructor(private readonly database: DatabaseSync) {}

  cohort(from: number, to: number, withinMs: number): SloCohort {
    const rows = this.database
      .prepare(
        `
      SELECT s.id, EXISTS (
        SELECT 1 FROM operations_events e
        WHERE e.trace_id = s.id AND e.kind = 'judge.completed'
          AND ROUND(unixepoch(e.occurred_at, 'subsec') * 1000) <= s.submitted_at + ?
      ) AS met
      FROM submissions s WHERE s.submitted_at >= ? AND s.submitted_at <= ?
      ORDER BY s.submitted_at
    `,
      )
      .all(withinMs, from, to) as unknown as { id: string; met: number }[];
    const missed = rows.filter(({ met }) => met === 0).map(({ id }) => id);
    return {
      accepted: rows.length,
      met: rows.length - missed.length,
      missedTraceIds: missed.slice(0, MAX_TRACES),
    };
  }

  fire(at: string, { accepted, met, missedTraceIds }: SloCohort) {
    // The partial unique index allows a single open alert.
    const row = this.database
      .prepare(
        `INSERT INTO operations_alerts(fired_at, accepted, met, trace_ids) VALUES (?, ?, ?, ?)
         ON CONFLICT DO NOTHING RETURNING id`,
      )
      .get(at, accepted, met, JSON.stringify(missedTraceIds)) as
      | { id: number }
      | undefined;
    return row?.id;
  }

  resolve(at: string) {
    const row = this.database
      .prepare(
        "UPDATE operations_alerts SET resolved_at = ? WHERE resolved_at IS NULL RETURNING id",
      )
      .get(at) as { id: number } | undefined;
    return row?.id;
  }

  recent(): SloAlert[] {
    const rows = this.database
      .prepare(
        `SELECT id, fired_at AS firedAt, resolved_at AS resolvedAt, accepted, met, trace_ids AS traceIds
         FROM operations_alerts ORDER BY id DESC LIMIT 20`,
      )
      .all() as unknown as (Omit<SloAlert, "traceIds"> & {
      traceIds: string;
    })[];
    return rows.map((row) => ({
      ...row,
      traceIds: JSON.parse(row.traceIds) as string[],
    }));
  }
}
