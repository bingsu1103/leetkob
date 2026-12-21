import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import type {
  MetricsWindow,
  OperationsMetrics,
} from "../domain/operations.model.js";

interface LabRow {
  labId: string;
  accepted: number;
  students: number;
  final: number;
  firstAccepted: number;
  lastAccepted: number;
}

interface LabEventRow {
  labId: string;
  reclaims: number;
  lastCompletedAt: string | null;
}

interface LabModelRow {
  labId: string;
  modelSubmissions: number;
  modelCalls: number;
  runCostUsd: number;
}

// These outcomes stop before the provider is contacted.
const NOT_CALLED = "('budget-exhausted', 'input-too-large')";
const OUTCOME = "json_extract(attributes, '$.outcome')";

function percentile(sorted: readonly number[], rank: number): number | null {
  return sorted[Math.ceil(sorted.length * rank) - 1] ?? null;
}

export class SqliteMetricsRepository {
  constructor(
    private readonly database: DatabaseSync,
    private readonly budget: (labId: string) => {
      spent: number;
      reserved: number;
      cap: number;
    },
  ) {}

  read({ from, to }: MetricsWindow): OperationsMetrics {
    const range = [from.toISOString(), to.toISOString()] as const;
    return {
      from: range[0],
      to: range[1],
      requests: this.requests(from.getTime(), to.getTime()),
      judging: this.judging(range),
      model: this.model(range),
      semantic: this.semantic(range),
      labs: this.labs(from.getTime(), to.getTime()),
    };
  }

  private all<T>(sql: string, ...values: SQLInputValue[]): T[] {
    return this.database.prepare(sql).all(...values) as unknown as T[];
  }

  private get<T>(sql: string, ...values: SQLInputValue[]): T {
    return this.database.prepare(sql).get(...values) as unknown as T;
  }

  private requests(from: number, to: number): OperationsMetrics["requests"] {
    const perMinute = this.all<{
      minute: number;
      total: number;
      clientErrors: number;
      serverErrors: number;
    }>(
      `
      SELECT minute, SUM(total) AS total,
        SUM(CASE WHEN status_class = 4 THEN total ELSE 0 END) AS clientErrors,
        SUM(CASE WHEN status_class = 5 THEN total ELSE 0 END) AS serverErrors
      FROM operations_requests WHERE minute > ? AND minute <= ?
      GROUP BY minute ORDER BY minute
    `,
      from - 60_000,
      to,
    );
    const sum = (key: "total" | "clientErrors" | "serverErrors") =>
      perMinute.reduce((total, row) => total + row[key], 0);
    return {
      total: sum("total"),
      clientErrors: sum("clientErrors"),
      serverErrors: sum("serverErrors"),
      perMinute: perMinute.map((row) => ({
        ...row,
        minute: new Date(row.minute).toISOString(),
      })),
    };
  }

  private durations(condition: string, range: readonly [string, string]) {
    const values = this.all<{ duration: number }>(
      `SELECT duration_ms AS duration FROM operations_events
       WHERE occurred_at >= ? AND occurred_at <= ? AND duration_ms IS NOT NULL AND ${condition}
       ORDER BY duration_ms`,
      ...range,
    ).map(({ duration }) => duration);
    return { p50Ms: percentile(values, 0.5), p95Ms: percentile(values, 0.95) };
  }

  private judging(
    range: readonly [string, string],
  ): OperationsMetrics["judging"] {
    return {
      ...this.get<{ completed: number; failed: number }>(
        `
        SELECT COUNT(CASE WHEN kind = 'judge.completed' THEN 1 END) AS completed,
          COUNT(CASE WHEN kind = 'judge.failed' THEN 1 END) AS failed
        FROM operations_events WHERE occurred_at >= ? AND occurred_at <= ?
      `,
        ...range,
      ),
      ...this.durations("kind = 'judge.completed'", range),
    };
  }

  private model(range: readonly [string, string]): OperationsMetrics["model"] {
    const totals = this.get<
      Omit<OperationsMetrics["model"], "p50Ms" | "p95Ms" | "models">
    >(
      `
      SELECT COUNT(CASE WHEN ${OUTCOME} NOT IN ${NOT_CALLED} THEN 1 END) AS calls,
        COUNT(CASE WHEN ${OUTCOME} IN ('provider-error', 'invalid-response') THEN 1 END) AS errors,
        COUNT(CASE WHEN ${OUTCOME} = 'timeout' THEN 1 END) AS timeouts,
        COUNT(CASE WHEN ${OUTCOME} = 'budget-exhausted' THEN 1 END) AS budgetExhausted,
        COALESCE(SUM(json_extract(attributes, '$.inputTokens')), 0) AS inputTokens,
        COALESCE(SUM(json_extract(attributes, '$.outputTokens')), 0) AS outputTokens,
        COALESCE(SUM(json_extract(attributes, '$.costUsd')), 0) AS costUsd
      FROM operations_events
      WHERE occurred_at >= ? AND occurred_at <= ? AND kind = 'model.completed'
    `,
      ...range,
    );
    const models = this.all<{ model: string }>(
      `
      SELECT DISTINCT json_extract(attributes, '$.model') AS model FROM operations_events
      WHERE occurred_at >= ? AND occurred_at <= ? AND kind = 'model.completed'
        AND ${OUTCOME} NOT IN ${NOT_CALLED} ORDER BY model
    `,
      ...range,
    ).map(({ model }) => model);
    return {
      ...totals,
      ...this.durations(
        `kind = 'model.completed' AND ${OUTCOME} NOT IN ${NOT_CALLED}`,
        range,
      ),
      models,
    };
  }

  private semantic(
    range: readonly [string, string],
  ): OperationsMetrics["semantic"] {
    const { decisions, unsure } = this.get<{
      decisions: number;
      unsure: number;
    }>(
      `
      SELECT COALESCE(SUM(json_extract(attributes, '$.semantic')), 0) AS decisions,
        COALESCE(SUM(json_extract(attributes, '$.unsure')), 0) AS unsure
      FROM operations_events
      WHERE occurred_at >= ? AND occurred_at <= ? AND kind = 'constraints.completed'
    `,
      ...range,
    );
    return {
      decisions,
      unsure,
      unsureRate: decisions === 0 ? null : unsure / decisions,
    };
  }

  // A run is every submission accepted in the window, whenever it finished.
  private labs(from: number, to: number): OperationsMetrics["labs"] {
    const cohort = "s.submitted_at >= ? AND s.submitted_at <= ?";
    const duplicates = new Map(
      this.all<{ labId: string; total: number }>(
        `
        SELECT lab_id AS labId, SUM(finals - 1) AS total FROM (
          SELECT s.lab_id, COUNT(*) AS finals FROM submissions s
          JOIN operations_events e ON e.trace_id = s.id AND e.kind = 'judge.completed'
          WHERE ${cohort} GROUP BY s.id
        ) GROUP BY lab_id
      `,
        from,
        to,
      ).map(({ labId, total }) => [labId, total]),
    );
    const model = new Map(
      this.all<LabModelRow>(
        `
        SELECT s.lab_id AS labId, COUNT(DISTINCT s.id) AS modelSubmissions,
          COUNT(*) AS modelCalls,
          COALESCE(SUM(json_extract(e.attributes, '$.costUsd')), 0) AS runCostUsd
        FROM submissions s
        JOIN operations_events e ON e.trace_id = s.id AND e.kind = 'model.completed'
        WHERE ${cohort} AND json_extract(e.attributes, '$.outcome') NOT IN ${NOT_CALLED}
        GROUP BY s.lab_id
      `,
        from,
        to,
      ).map((row) => [row.labId, row]),
    );
    const events = new Map(
      this.all<LabEventRow>(
        `
        SELECT s.lab_id AS labId,
          COUNT(CASE WHEN e.kind = 'judge.reclaimed' THEN 1 END) AS reclaims,
          MAX(CASE WHEN e.kind = 'judge.completed' THEN e.occurred_at END) AS lastCompletedAt
        FROM submissions s JOIN operations_events e ON e.trace_id = s.id
        WHERE ${cohort} GROUP BY s.lab_id
      `,
        from,
        to,
      ).map((row) => [row.labId, row]),
    );
    return this.all<LabRow>(
      `
      SELECT s.lab_id AS labId, COUNT(*) AS accepted,
        COUNT(DISTINCT s.student_id) AS students, COUNT(s.result) AS final,
        MIN(s.submitted_at) AS firstAccepted, MAX(s.submitted_at) AS lastAccepted
      FROM submissions s WHERE ${cohort} GROUP BY s.lab_id ORDER BY s.lab_id
    `,
      from,
      to,
    ).map(({ firstAccepted, lastAccepted, ...lab }) => {
      const calls = model.get(lab.labId);
      const { reclaims = 0, lastCompletedAt = null } =
        events.get(lab.labId) ?? {};
      const { spent, reserved, cap } = this.budget(lab.labId);
      return {
        ...lab,
        duplicateSubmissions: lab.accepted - lab.students,
        duplicateFinals: duplicates.get(lab.labId) ?? 0,
        reclaims,
        firstAcceptedAt: new Date(firstAccepted).toISOString(),
        lastAcceptedAt: new Date(lastAccepted).toISOString(),
        lastCompletedAt,
        drainMs:
          lab.final === lab.accepted && lastCompletedAt !== null
            ? Date.parse(lastCompletedAt) - firstAccepted
            : null,
        modelSubmissions: calls?.modelSubmissions ?? 0,
        modelCalls: calls?.modelCalls ?? 0,
        runCostUsd: calls?.runCostUsd ?? 0,
        spent,
        reserved,
        cap,
      };
    });
  }
}
