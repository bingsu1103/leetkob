import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import type { PublicationReadiness } from "../domain/grade.model.js";

export class ReadPublicationReadiness {
  constructor(
    private readonly labs: LabRepository,
    private readonly now: () => Date,
    private readonly pendingJudge: (labId: string) => number,
    private readonly pendingTotal: (labId: string) => number,
    private readonly pendingRechecks: (labId: string) => number,
  ) {}

  execute(user: AuthenticatedUser | null, labId: string): PublicationReadiness {
    if (!user) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");
    const lab = this.labs.findLab(labId);
    if (!lab || !this.labs.isTaAssigned(user.id, lab.classId))
      throw new ApplicationError("ta-lab-not-found");
    const countedPendingJudge = this.pendingJudge(labId);
    const pendingRechecks = this.pendingRechecks(labId);
    const pendingReviews =
      Math.max(
        0,
        this.pendingTotal(labId) - countedPendingJudge - pendingRechecks,
      ) + lab.pendingReviewCount;
    return {
      classId: lab.classId,
      deadline: lab.deadline.toISOString(),
      countedPendingJudge,
      pendingReviews,
      pendingRechecks,
      canPublish:
        !lab.publishedAt &&
        this.now() >= lab.deadline &&
        countedPendingJudge + pendingReviews + pendingRechecks === 0,
      publishedAt: lab.publishedAt?.toISOString() ?? null,
    };
  }
}
