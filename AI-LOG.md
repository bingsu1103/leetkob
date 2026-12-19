# AI-LOG.md — CSC13114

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

## 2026-11-29 — Upstream audit and PA#3 real-model evaluation

Tool: OpenAI Codex.
Asked for: implement the missing signed demo codes and upstream request evidence.
Changed: a live probe showed that the routed response had no request ID. Patched
9Router 0.5.119 to preserve the upstream request header when converting a
stream to JSON. The strict checker stops on missing or reused request IDs or
missing usage. It preserves the spending caps and reserves for the serialized
router request plus framing before calling the provider.
Rejected: treating an HTTP 200, a synthetic completion ID, or a usage-only
router log as proof of an upstream request. Retained the published dev set and
its scorer.
Verified: the EC2 run recorded 47 distinct upstream IDs and all 55 hard-rule
pairs bypassed the model. The official scorer and a local re-score both
returned 0 wrongful deductions, 100.0% recall, and 0.0% unsure.
GPT-6.1 Sol via 9Router estimated USD 0.091456 across 47 calls, so 80
submissions with one semantic constraint estimate to USD 0.155670
(80 × 0.091456 ÷ 47). Two estimate to USD 0.311340.

Follow-up: restarted the deployed worker with the checked adapter and verified
three official submissions on the public HTTPS deployment. All three
returned AC on seven tests and model results reached the assigned TA. The
cross-class TA received 404 for the lab and review queue.

## 2026-11-29 — PA#3 submission preparation

Tool: OpenAI Codex with Superpowers.
Changed: recorded the public deployment and demo video, bundled the exact published dev-set tree, and reran the offline checker and local Docker suite. Public HTTPS probes and YouTube metadata confirmed reachability and the recording length.
Rejected: treating demo account identities as signed deployment codes, and treating router activity without upstream request IDs as a completed live dev-set eval.
Verified: the rebuilt Docker suite passed 193 tests. The offline checker reproduced all 102 official predictions and routing records byte for byte.

## 2026-11-29 — AWS demo deployment

Tool: OpenAI Codex.
Asked for: deploy LeeTKOB and 9Router on the AWS Free Plan demo host.
Changed: built the current working changes on EC2, served the application over HTTPS, and ran the judge worker and 9Router separately. The public health check passed and a signed synthetic submission returned AC on both sandbox tests.
Rejected: exposing the router dashboard publicly or transferring local provider secrets. The remote dashboard uses Session Manager port forwarding. After the owner configured the upstream, the EC2 router's usage ledger showed five successful GPT-6.1 Sol requests. This is deployment evidence only; it does not include the dev-set evaluation or upstream request IDs.

## 2026-11-29 — Local 9Router model configuration

Tool: OpenAI Codex.
Asked for: route semantic constraints through the installed 9Router with GPT-6.1 Sol.
Kept: sanitized model inputs, structured verdict validation, deadline, TA review and spending caps.
Changed: checked the local model catalog and selected `cx/gpt-6.1-sol`. An offline transport fixture checks the routed model, evidence and rejection of an oversized prompt before sending.
Rejected: using the GPT-6.2 alias absent from the installed router or inventing an upstream request ID.

Follow-up: 9Router reported a successful call with 802 input and 67 output tokens, matching the LeeTKOB ledger. The worker rejected the verdict payload. Added explicit JSON instructions on the routed path and tested a single JSON fence, while keeping the same verdict and evidence checks.

## 2026-11-10 — PA#2 rubric audit and harness design

Tool: OpenAI Codex.
Asked for: read the attached brief, rubric and template, identify every PA#2 requirement, and build the initial LeeTKOB harness.
Kept: the Node.js/TypeScript quality-gate structure and the choice of the irreversible Publish endpoint.
Changed: narrowed the generated system to an honest PA#2 in-memory contract harness; sandbox, LLM and persistence claims were moved to later milestones because they are not PA#2 deliverables.
Rejected: claiming full-system or sandbox completion from only an endpoint harness; the class brief makes that PA#3–PA#5 work.

## 2026-11-10 — Publish contract and contract tests

Tool: OpenAI Codex.
Asked for: specify and test `POST /labs/{labId}/publish` against the class brief and product-owner FAQ.
Kept: role/ownership checks, deadline and pending-review conflicts, RFC 9457 errors, and idempotent retry tests.
Changed: cross-class access returns the same `404 lab-not-found` as an unknown lab so callers cannot enumerate another class's data; tests now assert both cases.
Rejected: requiring an idempotency key for Publish; FAQ-12 says pressing Publish again changes nothing, so the resource state itself supplies natural idempotency and preserves the first audit fields.

## 2026-11-10 — CI, permissions and secret policy

Tool: OpenAI Codex.
Asked for: create matching local/CI commands plus written three-tier assistant permissions and secret controls.
Kept: separate lint, format-check, type-check and test commands used verbatim by GitHub Actions.
Changed: added coverage thresholds so the test command can fail on weak tests, and made the future model cost fields explicit but empty in `.env.example`.
Rejected: a fake API key and a guessed model price; PA#2 makes no model calls, and values must be selected and measured honestly in PA#3.

## 2026-11-10 — dependency security audit

Tool: OpenAI Codex.
Asked for: verify the locked dependency tree before committing the PA#2 baseline.
Kept: exact versions and the reproducible `npm ci` workflow.
Changed: `npm audit` found newly published high/critical advisories in the initially selected Fastify 5.6 and Vitest 4.0 releases; upgraded to patched Fastify 5.12 and Vitest 5.1, then reran the complete gate.
Rejected: submitting merely because lint/types/tests were green; those checks do not prove the dependency tree has no known vulnerability.

## 2026-11-10 — GitHub evidence run and billing-lock diagnosis

Tool: OpenAI Codex.
Asked for: create the public repository, protect `main`, and produce the required red-to-green CI evidence.
Kept: the public repository, required `quality-gate` branch check, PR-only changes, linear history, stale-review dismissal, and force-push/deletion blocks.
Changed: stopped treating the red PR as code evidence after the GitHub check annotation showed that no runner started because the owner's account was billing-locked; documented the incident as infrastructure-only and submitted a support ticket.
Rejected: claiming the red check as proof that lint or contract tests caught a defect; GitHub ran zero workflow steps, so that claim would be false.

## 2026-11-10 — local submission candidate

Tool: OpenAI Codex.
Asked for: finish every PA#2 artifact that does not depend on GitHub Actions and prepare a ZIP candidate.
Kept: strict local lint, format, type, contract-test, build, coverage and dependency-audit gates.
Changed: added a reproducible local verification record, concrete future model spending ceilings, and an explicit pending-evidence checklist.
Rejected: inflating the self-assessment to 100 while PR/tag CI links are still unavailable; the candidate remains 75/100 until those links are real.

## 2026-11-11 — final CI evidence after access restoration

Tool: OpenAI Codex.
Asked for: complete every remaining PA#2 rubric item after GitHub Actions access was restored.
Kept: the protected `main` rule and the same four local/CI commands.
Changed: created a fresh lint-failing commit on PR #1, verified its merge state was `BLOCKED`, then removed only the unused variable and obtained a green run; separately opened PR #2 with a code-only idempotency break and closed it after the unchanged contract test failed.
Rejected: reusing the earlier billing-lock failures as rubric evidence; the final links point only to runs whose logs show ESLint or Vitest actually executing and detecting the intended defect.

## 2026-11-27 — PA#3 submission queue and HTTP contract

Tool: OpenAI Codex with Superpowers.
Asked for: read the PA#2 repository and implement PA#3 queue, worker and sandbox.
Kept: the PA#2 Publish contract and its tests. Added a durable SQLite queue, a test snapshot per submission, idempotent upload receipts, and an owner-scoped status endpoint.
Changed: JSON-encoded the stored source after a Node 22 SQLite probe found that reading raw TEXT dropped everything after an embedded NUL. A queue regression test covers the original source and retries.
Rejected: a direct call to the judge from the HTTP handler and marking an infrastructure failure as a student verdict. The stopped-worker and stale-claim tests cover independent processing and exactly one stored result.

## 2026-11-27 — PA#3 worker and C++ sandbox

Tool: OpenAI Codex with Superpowers, including an independent sandbox code review.
Kept: a separate worker process, separate containers for compilation and each test, and a build context restricted to the toolchain files.
Changed: the first real Docker run exposed inactive tunnel interfaces and a wall-clock test parser that dropped a trailing field from the final Docker event. The network probe now rejects active external interfaces and still tests a route. The wall-clock probe matches SIGKILL and destroy by container ID. The review also added checks for the exact memory ceiling and zero swap before the probe writes and rereads its allocation.
Rejected: relying on killing the Docker client to enforce wall-clock time, or accepting Docker resource flags without checking that the daemon supports them. The wall probe checks real Docker events and the runner fails closed on missing cgroup capabilities or Docker.
Verified: Node 22.23.5 and the local Linux Docker engine passed all 51 tests, including 14 integration tests, and the build. The workflow enables the same Docker suite on the `pa3` tag. Tag CI evidence is pending.

## 2026-11-27 — NestJS and React architecture

Tool: OpenAI Codex with Superpowers.
Asked for: separate backend and frontend code, migrate the API to NestJS, and build a React frontend.
Kept: the Publish and submission assertions, SQLite lease semantics, and the Docker sandbox and probes. The existing tests now exercise Nest through the Fastify adapter.
Changed: strict TypeScript rejected an explicit undefined Nest logger option. The bootstrap now omits the logger option when logging is enabled. A malformed URL test showed that router errors bypass Nest's exception filter, so the Fastify framework error hook now reuses the same Problem Details writer. The review caught that a stalled request could leave the form disabled or stop status checks. Requests now have timeouts, and the form retains the idempotency key when retrying an unchanged payload.
Rejected: moving the judge into the HTTP process or introducing a second datastore during the framework migration. The Docker suite verifies the separate worker can still grade submissions after restart.
Verified: the Node 22 gate passed all 52 tests with the Docker suite enabled. A Chromium smoke check used the built React frontend and Nest API to surface an invalid lab, queue a valid submission, then display two AC verdicts after starting the worker. The check also verified the layout at a 390-pixel viewport.

## 2026-11-27 — Express HTTP adapter

Tool: OpenAI Codex with Superpowers.
Asked for: remove Fastify from the NestJS backend.
Kept: the public endpoints, response shapes, SQLite queue and isolated Docker worker.
Changed: Express accepts some request bodies that the previous adapter rejected before routing. The baseline HTTP probe captured the expected statuses. The Express body parsers and regression tests now cover an empty JSON body, the 400 KiB request limit and an unsupported media type. Contract tests send real loopback HTTP requests.
Rejected: using Express's default JSON size limit and treating unsupported media as an ordinary invalid submission. The contract tests verify the HTTP status and Problem Details content type.

## 2026-11-27 — Backend layers

Tool: OpenAI Codex with Superpowers and an independent layer review.
Asked for: design a clear layered backend and apply it to the existing NestJS code.
Kept: the HTTP contracts, the in-memory lab model, the SQLite schema and the separate Docker worker.
Changed: moved workflow and domain rules out of controllers, declared the repository and judge interfaces in the application layer, and wired the adapters at startup. Strict type checking caught a projected status field that had lost its discriminated union. The application now uses the narrowed status when building the student response.
Rejected: a folder-only move that would leave the HTTP layer directly calling SQLite. The review used ESLint probes and caught gaps for bare Node imports and dynamic imports. The lint gate now rejects those in the core as well as static imports from the domain into Docker. A concurrent Publish test checks that both authorized calls return the same first audit fields.

## 2026-11-27 — Pre-commit backend review

Tool: OpenAI Codex with Superpowers and an independent backend review.
Changed: the reviewer found that the Publish use case returned the stored audit timestamp as a mutable Date. A regression test changed both the clock object and the returned Date, reproducing a retry with the wrong timestamp. The domain now copies the timestamp when writing the record and when returning it.
Kept: the first publisher and timestamp are preserved across concurrent calls and retries. The regression test now runs alongside the HTTP contract and Docker suite.

## 2026-11-27 — PA#3 hard rules for Accepted submissions

Tool: OpenAI Codex with Superpowers, including parallel implementation of the worker and queue integration.
Kept: C++ compilation and syntax analysis inside the restricted Docker image. Judge results and private constraint decisions are written together under the worker's lease token.
Changed: the first compiler tests caught GCC's translation-unit filename in qualified names and missed calls that return aggregates. The plugin now resolves the declaration scopes and aggregate calls, and tests cover macros, namespace aliases and standard reverse members. Further tests caught compiler-generated jumps and remapped source lines. The checker distinguishes source goto statements from compiler-generated anonymous labels and returns unsure for untrustworthy line mappings. Review found an indirect-call gap and a CLI input path escape. Regression checks now cover an unchanged and a reassigned local function pointer, and the CLI rejects inputs that resolve outside the dataset.
Rejected: searching raw source text or flagging a standard header by association with its functions. The traps verify that comments, raw strings, a custom sort and an algorithm header used for swap do not produce violations.
Verified: the released dev set at `552c811db2d35a23d641bc4fdffc1ac120be1a28` remained byte-for-byte unchanged. Model-off decided 55/55 hard-rule pairs, caught all 15 hard-rule violations with accepted evidence, had zero wrongful deductions and made zero model calls. The full scorer returned 40.5% recall, 46.1% unsure and exit code 1 with all 47 semantic rules marked unsure.

## 2026-11-27 — Backend layer and role naming

Tool: OpenAI Codex with Superpowers.
Asked for: make backend file names identify both their subject and architectural role.
Changed: split the shared ports by feature, gave the domain models and policies separate names, and made API, worker and dataset CLI composition explicit under `bootstrap/`. The worker restart test now exercises the relocated entry point, and the dependency lint check covers the bootstrap directory.
Kept: existing HTTP contracts, judge tests, Docker limits and constraint decisions.
Verified: the built API and worker accepted and judged the demo submission through their renamed entry points. The relocated checker CLI produced a byte-identical prediction file and call log for all 102 official dev-set pairs.

## 2026-11-27 — NestJS feature modules

Tool: OpenAI Codex with Superpowers and an independent code review.
Asked for: organize the backend by feature and keep explicit layer boundaries inside each feature.
Changed: grouped labs, submissions, judging and constraints by feature. A contract test verifies that Publish and submissions share the same lab state through the two Nest modules. Review probes found that Nest called lifecycle hooks on the caller-owned repository and that ESLint allowed type-only imports with a Nest module's `.ts` specifier. The modules now inject a binding that keeps repository lifecycle with the caller, and ESLint checks both module import extensions.
Kept: the worker and dataset CLI compose their dependencies at their original entrypoints.
Verified: Node 22 passed all 74 tests with the Docker suite enabled. The compiled API queued a demo solution and the worker returned two AC verdicts. The compiled constraint CLI ran with model calls disabled.

## 2026-11-27 — Repository engineering rules

Tool: OpenAI Codex with Superpowers and Architecture Patterns.
Asked for: consolidate the architecture, code conventions, and repository rules in `AGENTS.md`.
Changed: documented feature ownership, allowed imports, React conventions, contract and judging invariants, and verification. Checked the import rules against ESLint and distinguished controller registration from controller implementation.

## 2026-11-27 — PA#3 semantic model and spending

Tool: OpenAI Codex with Superpowers and offline model-adapter tests.
Changed: integrated the pinned OpenAI model behind semantic routing. An independent review reproduced the sanitizer changing legitimate eight-digit program constants. The regression test separates program values from known and labelled identity data. Fake provider tests cover the request schema, source evidence, timeout, refusals, and cross-connection spend reservations.
Rejected: using model output to set deductions or treating unknown provider usage as a free call. Unaccounted requests retain their reservation.
Cost estimate: model `gpt-5.4-mini-2026-03-17`, using 2,000 uncached input and 200 output tokens at USD 0.75 and USD 4.50 per million respectively, is USD 0.0024 per call. At one call per submission, 80 submissions are estimated at USD 0.192. At two calls each they are estimated at USD 0.384. Live profiling remains pending.

## 2026-11-27 — PA#3 TA review and local demo

Tool: OpenAI Codex with Superpowers and an independent SQLite/authorization review.
Changed: added class-scoped lab creation, persisted lab definitions and review audit, and gated Publish on the latest attempts and their required reviews. Migration tests caught SQLite's embedded NUL behavior for job statements, so new statements use JSON encoding, as source already did. The live local flow also exposed a difference between official example output and the exact judge comparison. A new lab option covers trailing whitespace, with a Docker test proving that exact remains the default.
Rejected: exposing proposals before Publish or letting older attempts block or affect a student's grade. HTTP tests verify student and cross-class access, review evidence, the Publish gate and the final grade projection.
Verified: the original sort-merge statement, tests and three submissions ran through the compiled local API and worker. All three had seven AC test verdicts. The violation had hard-rule evidence and the other TA received 404.

## 2026-11-27 — PA#3 offline checker and evaluation

Tool: OpenAI Codex with Superpowers and Docker verification.
Changed: the checker reads statements as well as constraints and can run in a standalone non-root syntax-only container. A hard-linked report path test caught writes that could mutate a protected dataset file. Reports now replace their own directory entries.
Changed: the offline coverage gate found static imports of the Docker adapter in two Docker-only test files. The tests now load the adapter inside the enabled cases, following the existing sandbox suite. The assertions and coverage thresholds stay the same.
Rejected: requiring a Docker socket in the offline checker, and using labels as checker inputs. The host streams only the statement, constraints and source. The standalone image has no network or host mounts.
Verified: official dev set at `552c811db2d35a23d641bc4fdffc1ac120be1a28` remained clean. The image reproduced all 102 model-off predictions byte for byte with zero paid calls. Five separate synthetic cases also passed their judge tests and validated the hard-rule evidence.

## 2026-11-27 — PA#3 final local review

Tool: OpenAI Codex with Superpowers, Ponytail Review, and independent reviews of HTTP/storage, the model, and the offline checker.
Changed: a loopback test found a valid lab rejected by the submission body cap. Lab creation now has its own JSON limit. The worker catches renewal failures inside the timer and reports them through the retry loop. The API, worker, and CLI use one database-path configuration.
Changed: checker regression tests reproduced writes through a report symlink and over an internal dataset alias. Report paths now resolve the parent directory, replace the leaf entry, and stay outside the dataset. A Docker regression protects spaces inside an LF-delimited line.
Changed: fake-provider tests verify name-like literal redaction, exclusion of identity-redacted evidence lines, and handling of a billed response that completes beyond its deadline. The ledger records the charge even when the verdict becomes unsure.
Verified: the compiled HTTP demo now runs through TA confirmation and Publish. The checker image regenerated all 102 official predictions and routing records byte for byte.
Verified: Node.js 22.23.5 passed the default gate with 89 tests, the Docker-enabled gate with 114 tests, and the production build.

## 2026-11-29 — PA#3 frontend

Tool: Claude Code with Superpowers and design skills. Google Stitch produced early mockups from text prompts without repository code.
Changed: added sign-in, lab creation with problem folder import, the student lab, the TA review sheet and Publish on the existing API. A headless Chrome run covered folder import, queued and judged states, another TA's 404, both Publish gates, evidence selection and the published grade.
Changed: a manual read found that a failed source request could not be retried by selecting the same review item. Selecting an item now always requests its source again.
Changed: a Codex review of the frontend found that a lost receipt could lead to a duplicate submission, and that switching items allowed an earlier TA decision to overwrite a later one. Unresolved submissions now keep their key across reloads, and one review save runs at a time. The review also led to fixes in import validation, stale publication state, access codes left in browser storage, and keyboard focus.
Rejected: the Stitch screens invented an email account, plagiarism checks, per-test time and memory, and drafts. The API has none of these, so the screens leave them out.
Verified: the browser run used the synthetic eval case `sort-three` with the model off and the Docker worker.

## 2026-11-29 — PA#3 security review and hardening

Tool: OpenAI Codex with the open-code-review delegate skill reviewed the project. Claude Code reproduced the findings and wrote the fixes.
Changed: synthetic probes confirmed that trailing spaces could stall the worker for minutes, one student could fill the queue, five C++ constructs hid a banned call, and an identical resubmission usually escaped review after a confirmed violation. The fixes cover these, request authentication, body authorization, attempt and lab limits, model privacy and daily spend, exit codes, response headers, stale containers, and pinned CI actions. `test/security.test.ts` holds the regressions.
Changed: existing tests rejected two first attempts, a sanitizer that masked numeric constants and a daily cap below small budgets. The dev set rejected a third, which treated the compiler's array runtime call as an internal variant of `std::array`.
Changed: a second Codex review of these fixes found a missing rollback on Node 22.12, a path mismatch that bypassed body authorization, unfair turns after a completed claim, and several migration and parsing gaps. The fixes and their regressions are included.
Rejected: the review's claim that eval fixtures were missing. They were left out of the copy under review. Hiding per-test verdicts was also rejected, as it would remove a documented student result. The attempt limit bounds that disclosure.
Verified: the Docker-enabled suite passed 188 tests. Model-off predictions and the routing log for the official dev set at `552c811db2d35a23d641bc4fdffc1ac120be1a28` stayed byte for byte identical.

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

## PA5 release and incident

Tool: Codex, 19 December 2026. Codex checked the release workflow and CI rehearsal for Gia An.

- Changed — Added a build-time Git stamp, public GET /version, a comparison against a supplied Git ref and a deployment and rollback guide. The local production-mode API with a disposable database matched HEAD. Comparing the same API with HEAD^ failed on /version as expected.
- Rejected — The first stamp script checked only git diff HEAD. During implementation git status showed new source files as untracked while git diff --stat omitted them. The script now checks untracked build inputs too. The existing HTTPS host returned 200 for health but 404 for version, so it cannot be recorded as a verified PA5 release.
- Changed — Reconstructed the [incident](docs/postmortem/2026-12-01-semantic-recall.md) from the original commits and CI job times. The ordinary quality gate passed during the injected fault. Added a fake-provider test that failed with model-unsure against the historical faulty checker and passed with exact evidence against the restored checker.
- Rejected — Using job completion as the first failure would put detection four seconds late. Step 9 ended at 23:34:10 ICT and the job at 23:34:14 ICT according to the [failed job](https://github.com/bingsu1103/leetkob/actions/runs/46692143660/job/142802141985).

No live model was called in these checks. Production model name and measured spend for a PA5 lab remain to be recorded from the dashboard.

- Changed after verification — ESLint reported no-undef for the Node globals in verify-release.mjs and require-await for both fake callbacks. Bound the globals explicitly and returned resolved promises from the fakes.
