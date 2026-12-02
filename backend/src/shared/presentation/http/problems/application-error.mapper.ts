import type {
  ApplicationError,
  ApplicationErrorCode,
} from "../../../application/application.error.js";
import { createProblemDetails } from "./problem-details.response.js";

const PROBLEMS = {
  "invalid-operations-query": {
    status: 400,
    title: "Invalid operations query",
    detail: "Check the report type or trace identifier.",
  },
  "operations-not-found": {
    status: 404,
    title: "Report not found",
    detail: "No operations report has that type.",
  },
  "stale-review": {
    status: 409,
    title: "Review changed",
    detail: "Refresh the current review before deciding.",
  },
  "invalid-review-assignment": {
    status: 400,
    title: "Invalid assignment",
    detail: "Select a valid teaching assistant and review version.",
  },
  "review-assignee-not-found": {
    status: 404,
    title: "Assignee not found",
    detail: "No eligible teaching assistant has that identifier.",
  },
  "invalid-rubric-revision": {
    status: 400,
    title: "Invalid rubric revision",
    detail: "Provide a reason, current version, and valid rubric edits.",
  },
  "rubric-version-conflict": {
    status: 409,
    title: "Rubric changed",
    detail: "Read the current rubric before editing it again.",
  },
  "rubric-change-not-allowed": {
    status: 409,
    title: "Rubric change not allowed",
    detail: "Clarify, reduce, or remove an existing constraint.",
  },
  "invalid-notification-query": {
    status: 400,
    title: "Invalid notification query",
    detail: "Check the requested dates or page.",
  },
  "notification-not-found": {
    status: 404,
    title: "Notification not found",
    detail: "No notification visible to this user has that identifier.",
  },
  "draft-not-found": {
    status: 404,
    title: "Lab draft not found",
    detail: "No visible draft has that identifier.",
  },
  "draft-version-conflict": {
    status: 409,
    title: "Draft changed",
    detail: "Refresh the draft before editing it again.",
  },
  "invalid-preflight": {
    status: 400,
    title: "Invalid preflight",
    detail:
      "Provide a current draft version, reference source, valid samples and an idempotency key.",
  },
  "preflight-not-found": {
    status: 404,
    title: "Preflight not found",
    detail: "No visible preflight run has that identifier.",
  },
  "preflight-limit": {
    status: 429,
    title: "Preflight limit reached",
    detail: "Wait until an earlier check finishes.",
  },
  "invalid-appeal": {
    status: 400,
    title: "Invalid appeal",
    detail:
      "Provide a reason and valid decision fields when resolving an appeal.",
  },
  "appeal-not-found": {
    status: 404,
    title: "Appeal not found",
    detail: "No visible appeal or deduction has that identifier.",
  },
  "appeal-window-closed": {
    status: 409,
    title: "Appeal window closed",
    detail: "A deduction can be appealed in the seven days after publication.",
  },
  "appeal-conflict": {
    status: 409,
    title: "Appeal already exists or was resolved",
    detail: "Read the current appeal before continuing.",
  },
  "stale-appeal": {
    status: 409,
    title: "Appeal changed",
    detail: "Refresh the appeal before deciding.",
  },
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
  "invalid-class": {
    status: 400,
    title: "Invalid class request",
    detail: "Check the class, term, and page fields.",
  },
  "term-not-found": {
    status: 404,
    title: "Term not found",
    detail: "No term has that identifier.",
  },
  "class-archived": {
    status: 409,
    title: "Class is archived",
    detail: "An archived class or term is read-only.",
  },
  "class-archive-pending": {
    status: 409,
    title: "Class still in use",
    detail: "Finish publication and the appeal window before archiving.",
  },
  "invalid-roster": {
    status: 400,
    title: "Invalid roster file",
    detail: "Provide UTF-8 CSV with a username header and up to 1000 rows.",
  },
  "roster-not-found": {
    status: 404,
    title: "Roster preview not found",
    detail: "Create a fresh preview for this class.",
  },
  "roster-conflict": {
    status: 409,
    title: "Roster has conflicts",
    detail: "Review the rows and create a fresh preview.",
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
