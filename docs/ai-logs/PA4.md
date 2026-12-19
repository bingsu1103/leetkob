# PA#4 · AI log

The four product workflow entries dated 1 December are archived here alongside the PA#4 record. They came from the separate product branch merged in [PR #6](https://github.com/bingsu1103/leetkob/pull/6).

## PA4 evaluation and human review

- **Tool and part** Codex helped implement and verify CI scoring, marking
  packaging, fake-provider tests, and direct Publish HTTP tests.
- **Changed** The 9Router adapter accepted Markdown-fenced JSON. A new
  fake-provider case failed on that behavior, then passed after the adapter
  began requiring plain JSON on both routes. The existing request ID tests
  still validate both supported headers using plain JSON.
- **Changed** The marking launcher runs compiler analysis offline and keeps
  provider credentials in a separate model-only image. Smoke tests on both
  datasets wrote one prediction per pair. The official scorer's exit 1
  exposed the model-off recall and unsure limits.
- **Rejected** Reusing the PA#3 provider-backed prediction file as the CI
  input. The live runner generates predictions in the job and requires
  provider request IDs and usage for semantic calls. A run with an unset
  Actions key failed before the checker, as expected.
- **Rejected** Treating an integration branch's model-off CI report as proof
  of PA#4 live results. The workflow configuration and its documented
  baseline show why the reports measure different behavior.

- **Changed** The functional judge returned WA for the ten new source
  fixtures because their last output line had no newline. The fixtures now
  emit it, and the sandbox test checks all ten. Loading the Docker adapter
  inside the sandbox-enabled test kept the default coverage gate valid
  when Docker tests are disabled.

- **Changed** The gate evidence used a separate controlled-regression PR
  that still made real provider calls. The unchanged scorer measured
  40.5% recall and GitHub marked the required job failed. The corrective
  commit reverted the checker change. The release branch did not contain
  the simulated regression.

### PA#4 follow-up verification

- Codex traced each guardrail from a fake provider response to its verdict,
  review state or grade. New schema, evidence, timeout and deduction tests
  failed before their isolated fixes and passed afterward. The cost-cap HTTP
  test proves the denied fake call is never sent and the correct TA sees
  the reason.
- The previous ZIP used a declared total of 70 although its rows added to 52. The release now checks every archived row and matches their sum to
  the declared total and filename. The held-out claim is explicitly a
  projection from the public dev set.
- The published evaluator, labels and datasets were preserved. The new
  tag evaluation measures the release with three separate provider-backed
  runs, including cost and verdict stability.

## 2026-12-01 — Classroom product workflows and operations

Tool: OpenAI Codex with Superpowers executing-plans, test-driven-development,
and independent code review.
Changed: implemented classroom administration and roster import, lab authoring
and test preflight, rubric revisions, submission history, TA review, grade
publication and appeals, calendars and notifications, and operational tooling.
Kept the Nest API and worker on the shared SQLite database and preserved the
PA#3 access-code and HTTP paths. The owner selected local-only work and offline
evaluation.
Verified: regression tests exposed cross-role inbox access on shared legacy
IDs, stale browser tabs using a replacement cookie, and preview invalidating an
unchanged draft's preflight report. Added a role check, an account assertion
bound to each tab, and a no-write path for unchanged drafts. A recovery test
also caught the omission of empty product classes from restored counts.
Offline eval kept wrongful deductions at zero on both datasets and fell below
the recall and unsure quality gates. Recorded the load and recovery drill using
synthetic fixtures.
Final verification on Node 22.23.5 passed lint, formatting, type checking, build,
363 offline tests and all four coverage thresholds. The Docker suite passed
410 tests. Chromium passed seven journeys with either the fixture judge or
the Docker worker for student submissions. The final two load runs each
accepted 80 distinct submissions and produced 80 AC verdicts. The replacement
worker reclaimed one job after its lease expired.

## 2026-12-01 — Browser identity

Tool: OpenAI Codex with Superpowers executing-plans and TDD.
Changed: added SQLite-backed accounts, single-use activation, cookie sessions,
revocation and the admin account UI. Preserved the PA#3 bearer path.
Verified: contract tests caught missing authentication routes at RED. Browser
tests check that an administrator can revoke a student's session in another
browser context. Extracted the session gate from lab views so session component
tests exercise authentication in isolation and browser tests exercise routing.

## 2026-12-01 — Product test harness

Tool: OpenAI Codex with Superpowers executing-plans and test-driven-development.
Changed: separated Node and React component suites in Vitest, added a local
Chromium smoke test and wired it into CI.
Verified: the new test commands initially failed because the scripts were
missing. On Node 22, lint, formatting, typecheck, build, 155 offline tests
and one Chromium smoke test passed. Explicit test discovery avoids collecting
old suites under `tmp/`. The dependency audit also flagged the pre-existing
`cross-spawn@7.0.6` pulled in by ESLint.

## 2026-12-01 — Product rollout plan

Tool: OpenAI Codex with Superpowers writing-plans and test-driven-development.
Asked for: plan the complete product roadmap, including backend and frontend tests.
Changed: documented four releases with API interfaces, data migration rules,
test-first tasks and acceptance checks for the classroom workflows.
Rejected: starting with infrastructure changes before the classroom flows and
load baseline. Kept the current API, worker and SQLite topology in the plan.
Verified: traced each proposed feature to a task and checked the plan against
the existing contracts and test setup. The coverage review surfaced a missing
student dashboard read path, which the lab and submission plan now specifies.
