import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeCase } from "../../judging/domain/judge.model.js";
import type { SubmissionLimits } from "../domain/submission.policy.js";
import type { SubmissionStatus } from "../domain/submission.model.js";

interface RequestReceipt {
  id: string;
  matches: boolean;
}

export interface SubmissionRepository {
  findRequest(
    labId: string,
    studentId: string,
    key: string,
    source: string,
  ): RequestReceipt | undefined;
  enqueue(
    labId: string,
    studentId: string,
    key: string,
    source: string,
    tests: readonly JudgeCase[],
    constraints?: readonly Constraint[],
    statement?: string,
    limits?: SubmissionLimits,
    submittedAt?: number,
  ): RequestReceipt;
  read(
    id: string,
    studentId: string,
  ): (SubmissionStatus & { labId: string }) | undefined;
}
