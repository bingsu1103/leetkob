import { submissionsClosed } from "../../labs/domain/lab-lifecycle.policy.js";
import type { SubmissionStatus } from "../domain/submission.model.js";
import {
  isValidSource,
  SUBMISSION_LIMITS,
} from "../domain/submission.policy.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import type { ReviewRepository } from "../../reviews/application/review-repository.port.js";
import type { SubmissionRepository } from "./submission-repository.port.js";
import type { GradeRepository } from "../../grades/application/grade-repository.port.js";

function requireStudent(user: AuthenticatedUser | null): AuthenticatedUser {
  if (user === null) throw new ApplicationError("authentication-required");
  if (user.role !== "student")
    throw new ApplicationError("student-role-required");
  return user;
}

export class SubmissionWorkflowService {
  constructor(
    private readonly labs: LabRepository,
    private readonly submissions: SubmissionRepository,
    private readonly now: () => Date,
    private readonly reviews?: Pick<
      ReviewRepository,
      "listConfirmedDeductions"
    >,
    private readonly grades?: Pick<GradeRepository, "read">,
  ) {}

  submit(
    user: AuthenticatedUser | null,
    labId: string,
    key: unknown,
    source: string | undefined,
  ): string {
    const student = requireStudent(user);
    const lab = this.labs.findLab(labId);
    if (
      lab === undefined ||
      !this.labs.isStudentEnrolled(student.id, lab.classId)
    ) {
      throw new ApplicationError("student-lab-not-found");
    }
    if (
      typeof key !== "string" ||
      !/^[a-zA-Z0-9._-]{1,128}$/.test(key) ||
      !isValidSource(source)
    ) {
      throw new ApplicationError("invalid-submission");
    }

    let receipt = this.submissions.findRequest(lab.id, student.id, key, source);
    if (receipt === undefined) {
      const receivedAt = this.now();
      if (submissionsClosed(lab, () => receivedAt)) {
        throw new ApplicationError("submissions-closed");
      }
      if (!lab.tests?.length) throw new ApplicationError("judging-unavailable");
      receipt = this.submissions.enqueue(
        lab.id,
        student.id,
        key,
        source,
        lab.tests,
        lab.constraints,
        lab.statement,
        SUBMISSION_LIMITS,
        receivedAt.getTime(),
      );
    }
    if (!receipt.matches) throw new ApplicationError("idempotency-conflict");

    return receipt.id;
  }

  read(user: AuthenticatedUser | null, submissionId: string): SubmissionStatus {
    const { submission } = this.requireVisibleSubmission(user, submissionId);
    const { id } = submission;
    return submission.status === "judged"
      ? { id, status: submission.status, result: submission.result }
      : { id, status: submission.status };
  }

  readGrade(user: AuthenticatedUser | null, submissionId: string) {
    const { submission, lab } = this.requireVisibleSubmission(
      user,
      submissionId,
    );
    if (lab.publishedAt === null || submission.status !== "judged") {
      throw new ApplicationError("submission-not-found");
    }
    if (this.grades) {
      const grade = this.grades.read(submissionId);
      if (!grade) throw new ApplicationError("submission-not-found");
      return { submissionId, score: grade.score, deductions: grade.deductions };
    }
    const deductions = this.reviews?.listConfirmedDeductions(
      lab.id,
      submission.id,
    );
    if (deductions === undefined) {
      throw new ApplicationError("submission-not-found");
    }
    const score =
      submission.result.verdict === "AC"
        ? Math.max(
            0,
            10 - deductions.reduce((sum, item) => sum + item.deduction, 0),
          )
        : 0;
    return { submissionId, score, deductions };
  }

  private requireVisibleSubmission(
    user: AuthenticatedUser | null,
    submissionId: string,
  ) {
    const student = requireStudent(user);
    const submission = this.submissions.read(submissionId, student.id);
    const lab = submission && this.labs.findLab(submission.labId);
    if (
      submission === undefined ||
      lab === undefined ||
      !this.labs.isStudentEnrolled(student.id, lab.classId)
    ) {
      throw new ApplicationError("submission-not-found");
    }

    return { submission, lab };
  }
}
