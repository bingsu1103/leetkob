import type {
  ApplicationError,
  ApplicationErrorCode,
} from "../../../application/application.error.js";
import { createProblemDetails } from "./problem-details.response.js";

const PROBLEMS = {
  "authentication-required": {
    status: 401,
    title: "Authentication required",
    detail: "Supply a valid bearer token.",
  },
  "invalid-credentials": {
    status: 401,
    title: "Sign-in failed",
    detail: "The credentials are invalid or expired.",
  },
  "authentication-rate-limit": {
    status: 429,
    title: "Too many attempts",
    detail: "Wait before trying again.",
  },
  "invalid-origin": {
    status: 403,
    title: "Invalid application origin",
    detail: "Open the application to make this request.",
  },
  "admin-role-required": {
    status: 403,
    title: "Administrator role required",
    detail: "Only administrators can perform this operation.",
  },
  "invalid-account": {
    status: 400,
    title: "Invalid account request",
    detail: "Check the submitted account fields.",
  },
  "account-conflict": {
    status: 409,
    title: "Account conflict",
    detail: "This account change conflicts with an existing account.",
  },
  "account-not-found": {
    status: 404,
    title: "Account not found",
    detail: "No available account has that identifier.",
  },
  "ta-role-required": {
    status: 403,
    title: "TA role required",
    detail: "Only a teaching assistant may publish a lab.",
  },
  "student-role-required": {
    status: 403,
    title: "Student role required",
    detail: "Only students may submit and read their results.",
  },
  "ta-lab-not-found": {
    status: 404,
    slug: "lab-not-found",
    title: "Lab not found",
    detail: "No lab visible to this teaching assistant has that identifier.",
  },
  "ta-class-not-found": {
    status: 404,
    slug: "class-not-found",
    title: "Class not found",
    detail: "No class assigned to this teaching assistant has that identifier.",
  },
  "invalid-lab": {
    status: 400,
    title: "Invalid lab",
    detail:
      "Provide a title, statement, future UTC deadline, judge tests, and distinct constraints.",
  },
  "student-lab-not-found": {
    status: 404,
    slug: "lab-not-found",
    title: "Lab not found",
    detail: "No lab visible to this student has that identifier.",
  },
  "submission-deadline-not-reached": {
    status: 409,
    title: "Submission deadline not reached",
    detail:
      "The whole lab can be published only after its submission deadline.",
  },
  "reviews-pending": {
    status: 409,
    title: "Reviews pending",
    detail:
      "Every queued violation, unsure verdict, and sampled pass needs a TA decision.",
  },
  "invalid-submission": {
    status: 400,
    title: "Invalid submission",
    detail:
      "Provide an Idempotency-Key and a nonempty C++ source of at most 64 KiB.",
  },
  "submissions-closed": {
    status: 409,
    title: "Submissions closed",
    detail: "This lab no longer accepts new submissions.",
  },
  "judging-unavailable": {
    status: 409,
    title: "Judging unavailable",
    detail: "The lab has no judging tests.",
  },
  "idempotency-conflict": {
    status: 409,
    title: "Idempotency conflict",
    detail: "The key was already used for a different submission.",
  },
  "submission-not-found": {
    status: 404,
    title: "Submission not found",
    detail: "No submission visible to this student has that identifier.",
  },
  "review-not-found": {
    status: 404,
    title: "Review not found",
    detail: "No review in this lab has those identifiers.",
  },
  "invalid-review": {
    status: 400,
    title: "Invalid review",
    detail:
      "Provide a decision, a reason, and valid source line numbers for a violation.",
  },
  "reviews-closed": {
    status: 409,
    title: "Reviews closed",
    detail: "The lab has been published.",
  },
  "submission-limit": {
    status: 429,
    title: "Submission limit reached",
    detail:
      "Wait for earlier attempts to be judged, or stop if the lab's attempts are used up.",
  },
  "lab-limit": {
    status: 429,
    title: "Lab limit reached",
    detail: "The class has reached its limit of labs.",
  },
} satisfies Record<
  ApplicationErrorCode,
  { status: number; slug?: string; title: string; detail: string }
>;

export function toApplicationProblemDetails(
  error: ApplicationError,
  instance: string,
) {
  const entry = PROBLEMS[error.code];
  return {
    ...createProblemDetails(
      "slug" in entry ? entry.slug : error.code,
      entry.title,
      entry.status,
      entry.detail,
      instance,
    ),
    ...(error.pendingReviewCount === undefined
      ? {}
      : { pendingReviewCount: error.pendingReviewCount }),
  };
}
