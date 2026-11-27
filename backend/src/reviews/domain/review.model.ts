import type { Evidence } from "../../constraints/domain/constraint.model.js";

export interface HumanReview {
  verdict: "pass" | "violation";
  evidence: readonly Evidence[];
  reason: string;
  reviewedBy: string;
  reviewedAt: string;
}

export interface PublishedDeduction {
  constraint: string;
  description: string;
  deduction: number;
  evidence: readonly Evidence[];
  reason: string;
}
