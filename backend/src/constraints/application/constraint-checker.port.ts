import type {
  Constraint,
  ConstraintVerdict,
} from "../domain/constraint.model.js";

export interface ConstraintDecision extends ConstraintVerdict {
  constraint: string;
  method: "hard-rule" | "model" | "model-off" | "model-unavailable";
}

export interface ConstraintCheckContext {
  statement: string;
  labId: string;
  submissionId?: string;
  identities?: readonly string[];
}

export type CheckSemanticConstraint = (
  source: string,
  constraint: Constraint,
  context?: ConstraintCheckContext,
) => Promise<ConstraintVerdict>;

export type CheckConstraints = (
  source: string,
  constraints: readonly Constraint[],
  context?: ConstraintCheckContext,
) => Promise<readonly ConstraintDecision[]>;
