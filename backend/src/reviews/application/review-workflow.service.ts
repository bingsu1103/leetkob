import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import { reviewEvidence } from "../domain/review-evidence.policy.js";
import type { ReviewRepository } from "./review-repository.port.js";

interface ReviewInput {
  decision: "confirm" | "dismiss";
  reason: string;
  lines?: readonly number[];
}

function isEvidenceLines(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((line: unknown) => typeof line === "number")
  );
}

function readInput(body: unknown): ReviewInput {
  if (
    typeof body !== "object" ||
    body === null ||
    !("decision" in body) ||
    (body.decision !== "confirm" && body.decision !== "dismiss") ||
    !("reason" in body) ||
    typeof body.reason !== "string" ||
    body.reason.length > 1000 ||
    body.reason.trim() === ""
  ) {
    throw new ApplicationError("invalid-review");
  }
  const lines = "lines" in body ? body.lines : undefined;
  if (lines !== undefined && !isEvidenceLines(lines)) {
    throw new ApplicationError("invalid-review");
  }
  return {
    decision: body.decision,
    reason: body.reason.trim(),
    ...(lines === undefined ? {} : { lines }),
  };
}

export class ReviewWorkflowService {
  constructor(
    private readonly labs: LabRepository,
    private readonly reviews: ReviewRepository,
    private readonly now: () => Date,
  ) {}

  list(user: AuthenticatedUser | null, labId: string) {
    this.requireLab(user, labId);
    return { items: this.reviews.listReviews(labId) };
  }

  read(user: AuthenticatedUser | null, labId: string, submissionId: string) {
    this.requireLab(user, labId);
    const submission = this.reviews.findSubmission(labId, submissionId);
    if (!submission) throw new ApplicationError("review-not-found");
    return submission;
  }

  submit(
    user: AuthenticatedUser | null,
    labId: string,
    submissionId: string,
    constraintId: string,
    body: unknown,
  ) {
    const { lab, ta } = this.requireLab(user, labId);
    if (lab.publishedAt !== null) throw new ApplicationError("reviews-closed");

    const submission = this.reviews.findSubmission(labId, submissionId);
    const item = submission?.items.find(
      (entry) => entry.constraint.id === constraintId,
    );
    if (!submission || !item) throw new ApplicationError("review-not-found");

    const { decision, reason, lines } = readInput(body);
    const verdict = decision === "confirm" ? "violation" : "pass";
    const suggested = item.verdict === "violation" ? item.evidence : [];
    const evidence =
      verdict === "violation"
        ? reviewEvidence(submission.source, lines, suggested)
        : [];
    if (!evidence) throw new ApplicationError("invalid-review");

    const review = this.reviews.recordReview(
      labId,
      submissionId,
      constraintId,
      {
        verdict,
        evidence,
        reason,
        reviewedBy: ta.id,
        reviewedAt: this.now().toISOString(),
      },
    );
    if (!review) throw new ApplicationError("review-not-found");
    return review;
  }

  private requireLab(user: AuthenticatedUser | null, labId: string) {
    if (user === null) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");
    const lab = this.labs.findLab(labId);
    if (!lab || !this.labs.isTaAssigned(user.id, lab.classId))
      throw new ApplicationError("ta-lab-not-found");
    return { lab, ta: user };
  }
}
