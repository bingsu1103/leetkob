import type { ConstraintDecision } from "../../constraints/application/constraint-checker.port.js";
import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type {
  HumanReview,
  PublishedDeduction,
} from "../domain/review.model.js";

export interface ReviewItem extends Omit<ConstraintDecision, "constraint"> {
  submissionId: string;
  constraint: Constraint;
  required: boolean;
  review?: HumanReview;
}

export interface VersionedReviewItem extends ReviewItem {
  assigneeId: string | null;
  version: number;
}

export interface ReviewAssignment {
  submissionId: string;
  constraintId: string;
  assigneeId: string | null;
  version: number;
}

export interface ReviewAssignmentChange {
  assigneeId: string | null;
  expectedVersion: number;
  assignedBy: string;
  assignedAt: string;
}

export interface ReviewSubmission {
  source: string;
  items: readonly VersionedReviewItem[];
}

export interface ReviewRepository {
  listReviews(labId: string): readonly VersionedReviewItem[];
  findSubmission(
    labId: string,
    submissionId: string,
  ): ReviewSubmission | undefined;
  countPending(labId: string): number;
  recordReview(
    labId: string,
    submissionId: string,
    constraintId: string,
    review: HumanReview,
    expectedVersion?: number,
  ): ReviewItem | undefined;
  recordVersionedReview(
    labId: string,
    submissionId: string,
    constraintId: string,
    review: HumanReview,
    expectedVersion: number,
  ): VersionedReviewItem | undefined;
  assignReview(
    labId: string,
    submissionId: string,
    constraintId: string,
    change: ReviewAssignmentChange,
  ): ReviewAssignment | undefined;
  listConfirmedDeductions(
    labId: string,
    submissionId: string,
  ): readonly PublishedDeduction[] | undefined;
}
