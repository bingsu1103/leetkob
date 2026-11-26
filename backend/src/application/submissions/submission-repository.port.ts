import type { Constraint } from "../../domain/constraints/constraint.model.js";
import type {
  JudgeCase,
  SubmissionStatus,
} from "../../domain/submissions/submission.model.js";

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
  ): RequestReceipt;
  read(
    id: string,
    studentId: string,
  ): (SubmissionStatus & { labId: string }) | undefined;
}
