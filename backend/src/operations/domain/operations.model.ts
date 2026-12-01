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

export interface OperationEvent {
  occurredAt: string;
  kind:
    | "submission.received"
    | "judge.claimed"
    | "judge.reclaimed"
    | "judge.completed"
    | "judge.failed";
  traceId: string;
  requestId: string | null;
  durationMs: number | null;
}
