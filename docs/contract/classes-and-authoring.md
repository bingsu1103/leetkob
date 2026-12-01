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
scope. Filters include `status`, `dueBefore`, `q`, and `cursor`. Students only
see opened labs. A TA creates a draft at `POST /classes/{id}/lab-drafts`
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
