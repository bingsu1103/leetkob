import type { Publication } from "../domain/lab.model.js";
import type { ReviewRepository } from "../../reviews/application/review-repository.port.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { LabRepository } from "./lab-repository.port.js";

export class PublishLabUseCase {
  constructor(
    private readonly labs: LabRepository,
    private readonly now: () => Date,
    private readonly reviews?: Pick<ReviewRepository, "countPending">,
  ) {}

  publish(user: AuthenticatedUser | null, labId: string): Publication {
    if (user === null) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");

    const lab = this.labs.findLab(labId);
    if (lab === undefined || !this.labs.isTaAssigned(user.id, lab.classId)) {
      throw new ApplicationError("ta-lab-not-found");
    }
    const publishAt = lab.publishedAt ?? this.now();
    if (lab.publishedAt === null && publishAt >= lab.deadline) {
      const pending = this.reviews?.countPending(lab.id) ?? 0;
      if (pending > 0) {
        throw new ApplicationError(
          "reviews-pending",
          pending + lab.pendingReviewCount,
        );
      }
    }
    const outcome = this.labs.publish(lab.id, user.id, publishAt);
    switch (outcome.status) {
      case "before-deadline":
        throw new ApplicationError("submission-deadline-not-reached");
      case "reviews-pending":
        throw new ApplicationError(
          "reviews-pending",
          outcome.pendingReviewCount,
        );
      case "published":
        return outcome.publication;
    }
  }
}
