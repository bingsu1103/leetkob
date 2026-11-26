import type {
  Constraint,
  ConstraintVerdict,
} from "../../domain/constraints/constraint.model.js";

export interface ConstraintDecision extends ConstraintVerdict {
  constraint: string;
  method: "hard-rule" | "model" | "model-off" | "model-unavailable";
}

export type CheckConstraints = (
  source: string,
  constraints: readonly Constraint[],
) => Promise<readonly ConstraintDecision[]>;
