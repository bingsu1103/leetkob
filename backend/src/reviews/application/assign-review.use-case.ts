import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { ReviewRepository } from "./review-repository.port.js";

export class AssignReviewUseCase {
  constructor(
    private readonly labs: LabRepository,
    private readonly reviews: Pick<ReviewRepository, "assignReview">,
    private readonly now: () => Date,
  ) {}

  execute(
    user: AuthenticatedUser | null,
    labId: string,
    submissionId: string,
    constraintId: string,
    body: unknown,
  ) {
    if (user === null) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");
    const lab = this.labs.findLab(labId);
    if (!lab || !this.labs.isTaAssigned(user.id, lab.classId))
      throw new ApplicationError("ta-lab-not-found");
    if (lab.publishedAt !== null) throw new ApplicationError("reviews-closed");
    if (
      typeof body !== "object" ||
      body === null ||
      Object.keys(body).length !== 2 ||
      !("assigneeId" in body) ||
      !("expectedVersion" in body)
    ) {
      throw new ApplicationError("invalid-review-assignment");
    }
    const { assigneeId, expectedVersion } = body;
    if (
      (assigneeId !== null &&
        (typeof assigneeId !== "string" ||
          !/^[a-zA-Z0-9._-]{1,128}$/.test(assigneeId))) ||
      typeof expectedVersion !== "number" ||
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 1
    ) {
      throw new ApplicationError("invalid-review-assignment");
    }
    if (assigneeId !== null && !this.labs.isTaAssigned(assigneeId, lab.classId))
      throw new ApplicationError("review-assignee-not-found");
    const result = this.reviews.assignReview(
      labId,
      submissionId,
      constraintId,
      {
        assigneeId,
        expectedVersion,
        assignedBy: user.id,
        assignedAt: this.now().toISOString(),
      },
    );
    if (!result) throw new ApplicationError("review-not-found");
    return result;
  }
}
