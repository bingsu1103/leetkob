export interface Constraint {
  id: string;
  text: string;
  deduction: number;
  clarification?: string;
}

export interface Evidence {
  line: number;
  text: string;
}

export type ConstraintUncertainty =
  | "model-unsure"
  | "invalid-model-response"
  | "invalid-model-evidence"
  | "model-timeout"
  | "model-budget-exhausted"
  | "model-provider-error"
  | "model-input-too-large"
  | "missing-model-context";

export interface ConstraintVerdict {
  verdict: "pass" | "violation" | "unsure";
  evidence: readonly Evidence[];
  reason?: ConstraintUncertainty;
}
