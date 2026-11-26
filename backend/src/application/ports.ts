import type { Lab, PublicationOutcome } from "../domain/lab.js";
import type {
  JudgeCase,
  JudgeResult,
  SubmissionStatus,
} from "../domain/submission.js";

export interface LabRepository {
  findLab(labId: string): Readonly<Lab> | undefined;
  isTaAssigned(taId: string, classId: string): boolean;
  isStudentEnrolled(studentId: string, classId: string): boolean;
  // Apply publication rules and preserve the first audit fields in one operation.
  publish(labId: string, taId: string, now: Date): PublicationOutcome;
}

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
  ): RequestReceipt;
  read(
    id: string,
    studentId: string,
  ): (SubmissionStatus & { labId: string }) | undefined;
}

export interface ClaimedSubmission {
  id: string;
  token: string;
  source: string;
  tests: readonly JudgeCase[];
}

export interface JudgeQueue {
  claim(now: number, leaseMs: number): ClaimedSubmission | undefined;
  renew(claim: ClaimedSubmission, leaseUntil: number): void;
  complete(claim: ClaimedSubmission, result: JudgeResult): boolean;
}

export type JudgeSubmission = (
  source: string,
  tests: readonly JudgeCase[],
) => Promise<JudgeResult>;
