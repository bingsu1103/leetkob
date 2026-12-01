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
    const { review, version } = this.prepareDecision(
      user,
      labId,
      submissionId,
      constraintId,
      body,
      false,
    );
    const updated = this.reviews.recordReview(
      labId,
      submissionId,
      constraintId,
      review,
      version,
    );
    if (!updated) throw new ApplicationError("review-not-found");
    return updated;
  }

  submitDecision(
    user: AuthenticatedUser | null,
    labId: string,
    submissionId: string,
    constraintId: string,
    body: unknown,
  ) {
    const { review, version } = this.prepareDecision(
      user,
      labId,
      submissionId,
      constraintId,
      body,
      true,
    );
    const updated = this.reviews.recordVersionedReview(
      labId,
      submissionId,
      constraintId,
      review,
      version,
    );
    if (!updated) throw new ApplicationError("review-not-found");
    return updated;
  }

  private prepareDecision(
    user: AuthenticatedUser | null,
    labId: string,
    submissionId: string,
    constraintId: string,
    body: unknown,
    requireVersion: boolean,
  ) {
    const { lab, ta } = this.requireLab(user, labId);
    if (lab.publishedAt !== null) throw new ApplicationError("reviews-closed");

    const submission = this.reviews.findSubmission(labId, submissionId);
    const item = submission?.items.find(
      (entry) => entry.constraint.id === constraintId,
    );
    if (!submission || !item) throw new ApplicationError("review-not-found");

    const { decision, reason, lines } = readInput(body);
    if (requireVersion) {
      const expected =
        typeof body === "object" && body !== null && "expectedVersion" in body
          ? body.expectedVersion
          : undefined;
      if (
        typeof expected !== "number" ||
        !Number.isSafeInteger(expected) ||
        expected < 1
      )
        throw new ApplicationError("invalid-review");
      if (item.version !== expected) throw new ApplicationError("stale-review");
    }
    const verdict = decision === "confirm" ? "violation" : "pass";
    const suggested = item.verdict === "violation" ? item.evidence : [];
    const evidence =
      verdict === "violation"
        ? reviewEvidence(submission.source, lines, suggested)
        : [];
    if (!evidence) throw new ApplicationError("invalid-review");

    return {
      version: item.version,
      review: {
        verdict,
        evidence,
        reason,
        reviewedBy: ta.id,
        reviewedAt: this.now().toISOString(),
      } as const,
    };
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
