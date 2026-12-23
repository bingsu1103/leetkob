# Class workspaces and lab authoring

Administrators manage terms at `GET/POST /admin/terms` and
`PATCH /admin/terms/{id}`, create classes at `POST /admin/classes`, and edit or
archive them at `PATCH /admin/classes/{id}`. They assign or remove a teaching
assistant at `PUT/DELETE /admin/classes/{id}/ta/{accountId}`. At least one
class-safe path is available to enroll students through staff.
`GET /classes` returns a scoped page, optionally filtered by `termId`.
`GET /classes/{id}` reads class metadata. Staff can read `GET /classes/{id}/members`
and add or remove a student with `PUT/DELETE /classes/{id}/students/{accountId}`.

Staff can preview a UTF-8 CSV with a `username` column at
`POST /classes/{id}/roster-imports/preview`. Each parsed row has its original
line, username, status, and whether it blocks the import. A preview applies
no changes to the roster. The matching `POST /classes/{id}/roster-imports/{previewId}/commit`
rechecks membership and account state, then returns inserted and skipped
counts. The preview belongs to its author and lasts 30 minutes.

`GET /classes/{id}/labs` and `GET /me/labs` return lab summaries in the user's
scope. Students only see opened labs. Both routes combine `status`, inclusive
`dueBefore`, title substring `q`, `difficulty` and exact topic `topic` filters
before paging by `cursor` (25 items per page). Title and topic matching ignore
case. The `unclassified` difficulty filter matches labs without a difficulty.

The class route also returns `availableTopics`, the distinct topics from all
visible labs in that class, including private drafts only for assigned TAs.
Students also receive `progress` with `easy`, `medium`, `hard` and `unclassified`
keys. Each maps to `{ ac, total }` for the entire class regardless of filters
or cursor. Every opened lab contributes once to its group's total, including
closed and published labs. Only the student's most recent submission per lab
(in receipt order) can count toward `ac`. A pending or non-AC retry supersedes
an earlier AC.

## Progress

`GET /me/progress` returns every opened lab in the student's classes once,
ordered by deadline, including closed and published labs. Each item has
`labId`, `classId`, `title`, `deadline`, `status` and `attempt`. `attempt`
describes the most recent receipt: `missing`, `pending` (queued or running),
`not-accepted` or `accepted`.

`GET /classes/{id}/progress` serves TAs assigned to the class. `students` lists
the whole roster with `id`, `displayName`, `submitted` and `accepted` lab
counts, including students who never submitted. `labs` lists every opened lab
with `missing`, the IDs of students without a submission. Other TAs receive the
same `404 class-not-found` as for an unknown class. Neither route exposes
source, test data or review decisions.

## Classification and drafts

Lab and draft definitions accept optional `difficulty` (`easy`, `medium` or
`hard`) and `topics` (an array of strings). Omit difficulty for an unclassified
lab. Topics are trimmed, internal whitespace is collapsed, and blanks and
case-insensitive duplicates are dropped, preserving the first spelling.
Each normalized topic and each topic query may have up to 200 UTF-16 code
units. Invalid metadata or filter values return `400 invalid-lab`. Drafts,
templates, student previews, lab details and summaries carry these fields
when set. Classification has no effect on judge tests or grading.

A TA creates a draft at `POST /classes/{id}/lab-drafts`
with an optional definition or template ID. `GET /lab-drafts/{id}` returns
the private draft. `PATCH /lab-drafts/{id}` takes its expected version and
updated definition. `GET /lab-drafts/{id}/student-preview` omits hidden test
inputs and expected outputs. `POST /lab-drafts/{id}/open` opens a valid draft
once and returns the lab ID. Retrying open with the same version returns
that ID. `GET/POST /lab-templates` lists and saves the TA's templates.

For preflight a TA uses `POST /lab-drafts/{id}/preflight-runs` with an
`Idempotency-Key`, draft version, reference source, and up to four incorrect
samples. The server returns `202` and the run ID. Poll
`GET /lab-drafts/{id}/preflight-runs/{runId}` for the reference verdicts,
sample verdicts, and warnings. The worker uses the isolated C++ sandbox.
A run becomes stale when its draft version changes. The response never includes
judge test values or submitted source. The existing PA#3 create-lab contract
continues to work.
