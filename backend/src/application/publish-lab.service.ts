import type { Publication } from "../domain/lab.js";
import type { AuthenticatedUser } from "../domain/user.js";
import { ApplicationError } from "./application-error.js";
import type { LabRepository } from "./ports.js";

export class PublishLabService {
  constructor(
    private readonly labs: LabRepository,
    private readonly now: () => Date,
  ) {}

  publish(user: AuthenticatedUser | null, labId: string): Publication {
    if (user === null) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");

    const lab = this.labs.findLab(labId);
    if (lab === undefined || !this.labs.isTaAssigned(user.id, lab.classId)) {
      throw new ApplicationError("ta-lab-not-found");
    }
    const outcome = this.labs.publish(
      lab.id,
      user.id,
      lab.publishedAt ?? this.now(),
    );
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
