export type ApplicationErrorCode =
  | "authentication-required"
  | "invalid-credentials"
  | "authentication-rate-limit"
  | "invalid-origin"
  | "admin-role-required"
  | "invalid-account"
  | "account-conflict"
  | "account-not-found"
  | "ta-role-required"
  | "student-role-required"
  | "ta-lab-not-found"
  | "ta-class-not-found"
  | "invalid-lab"
  | "student-lab-not-found"
  | "submission-deadline-not-reached"
  | "reviews-pending"
  | "invalid-submission"
  | "submissions-closed"
  | "judging-unavailable"
  | "idempotency-conflict"
  | "submission-not-found"
  | "review-not-found"
  | "invalid-review"
  | "reviews-closed"
  | "submission-limit"
  | "lab-limit";

export class ApplicationError extends Error {
  constructor(
    readonly code: ApplicationErrorCode,
    readonly pendingReviewCount?: number,
  ) {
    super(code);
  }
}
