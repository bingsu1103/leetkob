export interface ModelCallAudit {
  labId: string;
  submissionId: string | null;
  constraint: string;
  prompt: { instructions: string; input: string };
  providerRequestId: string | null;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  costUsd: number | null;
  balanceChargeUsd?: number;
  allowanceUsd?: number;
  modelCalled: boolean;
  status:
    | "ok"
    | "invalid-response"
    | "provider-error"
    | "timeout"
    | "input-too-large"
    | "budget-exhausted";
}
