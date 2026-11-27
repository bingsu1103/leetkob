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

export interface ReviewSubmission {
  source: string;
  items: readonly ReviewItem[];
}

export interface ReviewRepository {
  listReviews(labId: string): readonly ReviewItem[];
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
  ): ReviewItem | undefined;
  listConfirmedDeductions(
    labId: string,
    submissionId: string,
  ): readonly PublishedDeduction[] | undefined;
}
