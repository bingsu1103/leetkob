export type OperationsReportKind = "load" | "eval" | "recovery";

export interface WorkerObservation {
  id: string;
  lastSeen: string;
  active: boolean;
}

export interface Overview {
  observedAt: string;
  queueDepth: number;
  oldestQueuedMs: number | null;
  workers: WorkerObservation[];
  retries: number;
  judgeErrors: number;
  providerSpend: number;
  alerts: string[];
}

export interface LabBudget {
  reserved: number;
  spent: number;
  cap: number;
  unsureByReason: Record<string, number>;
}

export interface MetricsWindow {
  from: Date;
  to: Date;
}

interface RequestTotals {
  total: number;
  clientErrors: number;
  serverErrors: number;
}

interface Percentiles {
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface OperationsMetrics {
  from: string;
  to: string;
  requests: RequestTotals & {
    perMinute: (RequestTotals & { minute: string })[];
  };
  judging: Percentiles & { completed: number; failed: number };
  model: Percentiles & {
    calls: number;
    errors: number;
    timeouts: number;
    budgetExhausted: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    models: string[];
  };
  semantic: { decisions: number; unsure: number; unsureRate: number | null };
  labs: {
    labId: string;
    accepted: number;
    students: number;
    final: number;
    // Rows beyond one per student, and completions beyond one per row.
    duplicateSubmissions: number;
    duplicateFinals: number;
    reclaims: number;
    firstAcceptedAt: string;
    lastAcceptedAt: string;
    lastCompletedAt: string | null;
    // Null until every accepted submission has a final result.
    drainMs: number | null;
    modelSubmissions: number;
    modelCalls: number;
    runCostUsd: number;
    spent: number;
    reserved: number;
    cap: number;
  }[];
}

export interface OperationAttributes {
  labId?: string;
  constraint?: string;
  outcome?: string;
  model?: string;
  providerRequestId?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  semantic?: number;
  unsure?: number;
}

export interface OperationEvent {
  occurredAt: string;
  kind:
    | "submission.received"
    | "judge.claimed"
    | "judge.reclaimed"
    | "sandbox.completed"
    | "hard-rules.completed"
    | "model.completed"
    | "constraints.completed"
    | "judge.completed"
    | "judge.failed";
  traceId: string;
  requestId: string | null;
  durationMs: number | null;
  attributes?: OperationAttributes;
}
