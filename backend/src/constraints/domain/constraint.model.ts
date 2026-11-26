export interface Constraint {
  id: string;
  text: string;
  deduction: number;
}

export interface Evidence {
  line: number;
  text: string;
}

export interface ConstraintVerdict {
  verdict: "pass" | "violation" | "unsure";
  evidence: readonly Evidence[];
}
