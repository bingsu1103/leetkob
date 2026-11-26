import type { Constraint } from "../../domain/constraints/constraint.model.js";
import type {
  JudgeCase,
  JudgeResult,
} from "../../domain/submissions/submission.model.js";
import type { ConstraintDecision } from "../constraints/constraint-checker.port.js";

export interface ClaimedSubmission {
  id: string;
  token: string;
  source: string;
  tests: readonly JudgeCase[];
  constraints: readonly Constraint[];
}

export interface JudgeQueue {
  claim(now: number, leaseMs: number): ClaimedSubmission | undefined;
  renew(claim: ClaimedSubmission, leaseUntil: number): void;
  complete(
    claim: ClaimedSubmission,
    result: JudgeResult,
    decisions?: readonly ConstraintDecision[],
  ): boolean;
}
