# Grading, appeals and operations

The TA dashboard at `GET /me/ta-dashboard` summarizes assigned classes.
`GET /me/review-tasks` filters a scoped page of work by class and review
state, while `GET /labs/{id}/submission-overview` lists attempts, verdicts,
and roster totals. The student endpoints `GET /me/submissions` and
`GET /labs/{id}/my-submissions` include submitted time when recorded and
mark the last accepted receipt as the counted attempt, even while queued.

Teaching assistants can use `GET /labs/{id}/rubric-revisions` to inspect
revisions and `PATCH /labs/{id}/rubric` to reduce, clarify, or remove an
existing rule before publication. A revision takes an expected version and
reason. The worker rechecks affected current Accepted submissions while
preserving the original submission snapshot and earlier decisions for audit.
Students can read revisions for their assigned labs.

`PUT /labs/{id}/review-assignments/{submissionId}/{constraintId}` assigns
an eligible TA or clears an assignment with a null assignee. It and
`PUT /labs/{id}/reviews/{submissionId}/{constraintId}/decision` take
`expectedVersion` and return the current version. Stale changes return
`409`. The existing review endpoint remains available and advances the same
version when it writes a change.

`GET /labs/{id}/publication-readiness` summarizes pending judging, review,
and rubric rechecks. The existing Publish route commits one publication,
the grade snapshots, and the event in one SQLite transaction. The
student grade endpoint returns the effective grade after an accepted appeal.
`GET /me/grades` lists a student's published grades and revision history.
Each grade includes `appeals`, a map from constraint IDs to that student's
appeal IDs.
`GET /classes/{id}/gradebook` and `GET /classes/{id}/gradebook.csv` provide
the TA's published class scores, optionally filtered by lab.

A student files an appeal using
`POST /submissions/{submissionId}/deductions/{constraintId}/appeals`, with
a reason of up to 2,000 characters, within seven days after publication. The student and TA list their
scoped appeals via `GET /me/appeals` and `GET /classes/{id}/appeals`.
`GET /appeals/{id}` reads details. A TA decides with
`PUT /appeals/{id}/decision`, which takes a reason, `expectedVersion`,
and `accepted` or `rejected`. An accepted decision, grade revision,
audit entry, and notification event commit together.

Each deduction can be appealed once and cannot be reopened. Repeating the same
filing, or the same decision by the same TA, returns the original result. Appeal errors are:

| Problem type           | HTTP status | Meaning                                                                                                                                                  |
| ---------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-appeal`       | 400         | The reason, decision, version or cursor is malformed.                                                                                                    |
| `appeal-not-found`     | 404         | The lab is unpublished, the deduction does not exist, or the submission or appeal belongs to another student or class. The response is the same for all. |
| `appeal-window-closed` | 409         | Seven days have passed since publication.                                                                                                                |
| `appeal-conflict`      | 409         | The deduction already has an appeal with another reason, or the appeal was already resolved differently.                                                 |
| `stale-appeal`         | 409         | `expectedVersion` is no longer current.                                                                                                                  |

`GET /me/calendar` returns dates in an authorized range.
`GET /me/notifications` lists the user's notifications and unread count, and
`PUT /me/notifications/{id}/read` marks an item read. Notification targets
are checked against current membership.

Administrators and read-only viewers use `GET /ops/overview`,
`/ops/metrics`, `/ops/alerts`, `/ops/events`, and
`/ops/reports/{load|eval|recovery}`. They expose operational counts, SLO
alerts, bounded receipt and worker traces, and validated aggregate report
data. A viewer signs in with a signed `viewer:{name}` access code. The code
also reads `GET /ops/labs/{id}/budget`. Every other endpoint treats it as
unauthenticated, so it can read no submission, grade, or account and write
nothing.

- `/ops/metrics?from&to` takes optional UTC instants. The default is the last
  hour, and a malformed, reversed, or longer than 7 day range returns `400`.
  It returns request totals per minute, judging and model latency, model
  errors, timeouts, tokens and cost, the unsure rate, and one `labs` row per
  lab. A `labs` row covers the submissions accepted in the range: `accepted`,
  `students`, `final`, `duplicateSubmissions` (rows beyond one per student),
  `duplicateFinals` (completions beyond one per row), `reclaims`,
  `firstAcceptedAt`, `lastAcceptedAt`, `lastCompletedAt`, `drainMs` (null
  until every row is final), `modelSubmissions`, `modelCalls`, and
  `runCostUsd`. Its `spent`, `reserved`, and `cap` cover the whole lab.
- `/ops/alerts` returns the current SLO cohort and the 20 latest alerts with
  `firedAt`, `resolvedAt`, counts, and up to 20 missed trace IDs.
- `/ops/events?traceId={submissionId}` returns the steps of one submission.
  An event may carry `attributes`: lab, constraint, outcome, model, provider
  request ID, tokens, cost, and decision counts. It never carries a prompt,
  source, student identity, or credential.

A TA may read `GET /ops/labs/{id}/budget` for an
assigned lab. Endpoints use RFC 9457 Problem Details and preserve the
existing PA#3 submission and grade response shapes.
