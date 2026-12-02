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
a reason, within seven days after publication. The student and TA list their
scoped appeals via `GET /me/appeals` and `GET /classes/{id}/appeals`.
`GET /appeals/{id}` reads details. A TA decides with
`PUT /appeals/{id}/decision`, which takes a reason, `expectedVersion`,
and `accepted` or `rejected`. An accepted decision, grade revision,
audit entry, and notification event commit together.

`GET /me/calendar` returns dates in an authorized range.
`GET /me/notifications` lists the user's notifications and unread count, and
`PUT /me/notifications/{id}/read` marks an item read. Notification targets
are checked against current membership.

The administrator operations endpoints are `/ops/overview`,
`/ops/events`, and `/ops/reports/{load|eval|recovery}`. They expose
operational counts, bounded receipt and worker traces, and validated
aggregate report data. A TA may read `GET /ops/labs/{id}/budget` for an
assigned lab. Endpoints use RFC 9457 Problem Details and preserve the
existing PA#3 submission and grade response shapes.
