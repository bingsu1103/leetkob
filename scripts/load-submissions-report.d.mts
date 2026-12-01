type Verdict = "AC" | "WA" | "TLE" | "MLE" | "RE" | "CE";

interface Metadata {
  commit: string;
  environment: Record<string, unknown>;
}

interface Receipt {
  id: string;
  acceptMs: number;
}

interface Measurement {
  id: string;
  enqueuedAt: number;
  firstClaimAt: number | null;
  lastClaimAt: number | null;
  completedAt: number | null;
  claims: number;
  completions: number;
}

interface LoadReport extends Metadata {
  attempted: number;
  accepted: number;
  distinctReceipts: number;
  completed: number;
  p95AcceptMs: number | null;
  p95QueueMs: number | null;
  p95JudgeMs: number | null;
  retryCount: number;
  finalVerdicts: Partial<Record<Verdict, number>>;
  passed: boolean;
}

export function createLoadReport(
  observations: Metadata & {
    attempted: number;
    receipts: readonly Receipt[];
    telemetry: readonly Measurement[];
    verdicts: ReadonlyMap<string, Verdict>;
  },
): LoadReport;

export function parseLoopbackOrigin(value: string): {
  host: "127.0.0.1" | "::1";
  port: number;
};

export function waitForPoll(ms: number, signal: AbortSignal): Promise<void>;

export function runSubmissionLoad(
  fixture: Metadata & {
    baseUrl: string;
    labId: string;
    students: readonly string[];
    request?: typeof fetch;
    signal: AbortSignal;
    readTelemetry: () => readonly Measurement[];
  },
): Promise<LoadReport>;
