import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeCase, JudgeResult } from "../domain/judge.model.js";
import type { ConstraintDecision } from "../../constraints/application/constraint-checker.port.js";

export interface ClaimedSubmission {
  id: string;
  token: string;
  labId?: string;
  studentId?: string;
  statement?: string;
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
