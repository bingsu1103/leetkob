export type ApplicationErrorCode =
  | "authentication-required"
  | "ta-role-required"
  | "student-role-required"
  | "ta-lab-not-found"
  | "student-lab-not-found"
  | "submission-deadline-not-reached"
  | "reviews-pending"
  | "invalid-submission"
  | "submissions-closed"
  | "judging-unavailable"
  | "idempotency-conflict"
  | "submission-not-found";

export class ApplicationError extends Error {
  constructor(
    readonly code: ApplicationErrorCode,
    readonly pendingReviewCount?: number,
  ) {
    super(code);
  }
}
