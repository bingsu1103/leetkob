export interface JudgeStep {
  kind: "sandbox.completed" | "constraints.completed" | "judge.failed";
  submissionId: string;
  labId: string | null;
  durationMs: number;
  outcome?: string;
  semantic?: number;
  unsure?: number;
}

// Implementations must not throw: telemetry cannot decide a verdict.
export type ObserveJudgeStep = (step: JudgeStep) => void;
