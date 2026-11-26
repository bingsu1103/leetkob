import { submissionsClosed } from "../../domain/labs/lab-lifecycle.policy.js";
import type { SubmissionStatus } from "../../domain/submissions/submission.model.js";
import { isValidSource } from "../../domain/submissions/submission.policy.js";
import type { AuthenticatedUser } from "../../domain/identity/user.model.js";
import { ApplicationError } from "../errors/application.error.js";
import type { LabRepository } from "../labs/lab-repository.port.js";
import type { SubmissionRepository } from "./submission-repository.port.js";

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
      if (submissionsClosed(lab, this.now)) {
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
      );
    }
    if (!receipt.matches) throw new ApplicationError("idempotency-conflict");

    return receipt.id;
  }

  read(user: AuthenticatedUser | null, submissionId: string): SubmissionStatus {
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

    const { id } = submission;
    return submission.status === "judged"
      ? { id, status: submission.status, result: submission.result }
      : { id, status: submission.status };
  }
}
