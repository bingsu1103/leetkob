import type { JudgeResult } from "../../judging/domain/judge.model.js";
import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { SubmissionStatus } from "../domain/submission.model.js";

export interface MySubmissionSummary {
  id: string;
  labId: string;
  title: string;
  submittedAt: string | null;
  status: SubmissionStatus["status"];
  verdict?: JudgeResult["verdict"];
  isCounted: boolean;
}

export interface SubmissionHistoryPage {
  items: MySubmissionSummary[];
  nextCursor: string | null;
}

export interface SubmissionHistoryFilters {
  classId?: string | undefined;
  labId?: string | undefined;
  cursor?: string | undefined;
}

export interface SubmissionHistoryRepository {
  list(
    studentId: string,
    filters: SubmissionHistoryFilters,
  ): SubmissionHistoryPage;
}

export class ReadSubmissionHistoryUseCase {
  constructor(
    private readonly labs: Pick<LabRepository, "findLab" | "isStudentEnrolled">,
    private readonly history: SubmissionHistoryRepository,
  ) {}

  execute(
    user: AuthenticatedUser | null,
    filters: SubmissionHistoryFilters,
  ): SubmissionHistoryPage {
    if (!user) throw new ApplicationError("authentication-required");
    if (user.role !== "student")
      throw new ApplicationError("student-role-required");

    if (filters.labId !== undefined) {
      const lab = this.labs.findLab(filters.labId);
      if (
        !lab ||
        (filters.classId !== undefined && filters.classId !== lab.classId) ||
        !this.labs.isStudentEnrolled(user.id, lab.classId)
      ) {
        throw new ApplicationError("student-lab-not-found");
      }
    }

    return this.history.list(user.id, filters);
  }
}
