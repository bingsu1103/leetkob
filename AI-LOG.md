# Web · AI log

## Nguyễn Bảo An · WEB-05, WEB-06 and WEB-07

Codex with Superpowers, 21 December 2026.

- Changed — Unified both lab authoring routes and added a confirmation for unsaved changes. Playwright exercised the class picker, cancellation, draft reload, student preview and opening the lab.
- Changed — Added optional difficulty and topics to the existing lab definition. The API counts each student's latest attempt across the class. Contract tests cover a later non-AC attempt, filters, pagination and draft visibility. React renders a limited Markdown subset with literal HTML.
- Changed — Added per-tab source drafts, file replacement confirmation and deadline feedback. Component tests caught a late file read after navigation and a stale save during logout. The editor now ignores late reads and invalidates pending writes on session changes.
- Rejected — Comparing only the account ID on focus missed a replacement session for the same user. Review and regression tests showed old source could survive in pending retries. Session expiry now scopes both drafts and retries. A second regression test keeps a removed topic visible while its filter is still active.
- Changed after verification — TypeScript caught callers that still pass legacy access tokens to the retry helpers. Both session forms remain supported. The mobile browser check exposed an unreadable hour count for distant deadlines, so the countdown displays whole days separately.
- Added tests after the first full run passed all cases but missed coverage thresholds. Rendering the whole workspace exposed untested navigation, template and submission paths. The new cases follow both roles through those paths, including failed requests and retries. Coverage thresholds are unchanged.

## Ngô Gia An · WEB-01, WEB-02, WEB-03, WEB-15

Tool: Codex, 20 December 2026.

- Changed — Added sign-in guidance, a read-only profile, navigation and a personal submission calendar. Tests cover account roles, session expiry, failed pagination, repeated IDs and the Vietnamese day boundary.
- Rejected — Playwright found two matches for the password field in three existing scenarios because the visibility button also used an explicit password label. Kept the input label and gave the button its accessible name through its text. Preserved the original browser tests.
- Changed after integration — Kept the viewer role on the operations dashboard and preserved the unsaved draft prompt. The lab navigation tests caught an admin deep link to the TA editor landing on the new 404 screen. The link now returns to the role dashboard as before.

## Trương Nhật Đạt · WEB-04 and WEB-08

Tool: Claude Code (Claude Opus 5.6), 23 December 2026. Claude Fable reviewed the finished branch independently.

- Changed — Role changes and locks now ask for confirmation, name the person and say that their sessions end. The administrator can filter and count the accounts on the current page. Students see submitted and accepted progress per class, and TAs see every student and who has not submitted.
- Rejected — Adding the attempt state to `GET /me/labs`. An existing contract test fixes the exact fields of that response, so two read-only progress routes were added instead.
- Changed after verification — The role menu listed the read-only viewer, which cannot be assigned. It came from sharing the session labels in the earlier PA5 work. [The test](frontend/test/account-administration.test.tsx) now lists the three valid roles.
- Changed after verification — jsdom has no modal dialogs, so unit tests cannot prove Escape or focus behaviour. [A browser test](e2e/role-dashboards.spec.ts) checks both in Chromium, together with the accepted bar moving after a verdict without a reload.
- Changed after review — Fable found no blocking defect. It reported short dates on the new dashboards, an upcoming list that kept an old result, and focus lost after a confirmed change because the opener was still disabled. Failing checks were added first for the dates and the list, and the browser test covers the focus. Fable could not verify that late submissions are never counted. The submission workflow rejects them on receipt.

# PA5 AI log

| Member   | Criteria | Entries                                                                                                                                                             |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gia An   | C1, C5   | [Release and incident](#pa5-release-and-incident), [browser test after PR #9](#pa5-browser-test-after-merging-pr-9)                                                 |
| Bảo An   | C2, C4   | [C2 and C4](#pa5-c2-and-c4--nguyễn-bảo-an)                                                                                                                          |
| Nhật Đạt | C3, C6   | [Logs, metrics, traces and dashboard](#pa5-logs-metrics-traces-and-read-only-dashboard), [final audit](#pa5-final-audit), [submission check](#pa5-submission-check) |

## PA5 release and incident

Tool: Codex, 19 December 2026. Codex checked the release workflow and CI rehearsal for Gia An.

- Changed — Added a build-time Git stamp, public GET /version, a comparison against a supplied Git ref and a deployment and rollback guide. The local production-mode API with a disposable database matched HEAD. Comparing the same API with HEAD^ failed on /version as expected.
- Rejected — The first stamp script checked only git diff HEAD. During implementation git status showed new source files as untracked while git diff --stat omitted them. The script now checks untracked build inputs too. The existing HTTPS host returned 200 for health but 404 for version, so it cannot be recorded as a verified PA5 release.
- Changed — Reconstructed the [incident](docs/postmortem/2026-12-01-semantic-recall.md) from the original commits and CI job times. The ordinary quality gate passed during the injected fault. Added a fake-provider test that failed with model-unsure against the historical faulty checker and passed with exact evidence against the restored checker.
- Rejected — Using job completion as the first failure would put detection four seconds late. Step 9 ended at 23:34:10 ICT and the job at 23:34:14 ICT according to the [failed job](https://github.com/bingsu1103/leetkob/actions/runs/46692143660/job/142802141985).

No live model was called in these checks. See [the public run](#pa5-live-verification--gia-an) for subsequent production measurements.

- Changed after verification — ESLint reported no-undef for the Node globals in verify-release.mjs and require-await for both fake callbacks. Bound the globals explicitly and returned resolved promises from the fakes.

- Changed — Codex archived earlier entries by milestone. A comparison of all 33 original sections checked for omissions and duplicates. The PA5 self-assessment still links to this section.

- Changed — A disposable clone built successfully at 5e3ed8a, then a deliberate TypeScript error (TS2322) stopped the next build. The old dist/revision still identified the previous commit. Codex added a prebuild step to remove that stamp before compilation. The release guide also waits for the API to listen before checking the public SHA.

### EC2 candidate · Gia An · 22 December 2026

- Changed — Codex deployed main at `5c95044` after verifying SQLite backups and starting both releases against a migrated copy. The public release verifier matched the exact commit. Four sessions, a viewer and a synthetic AC exercised the [deployment checks](PA5.md#deploy-and-verify). No model was invoked for this submission.
- Rejected — The sample /srv symlink switch would have left the running units on PA4. Checking systemd and the live process directories showed separate release overrides under /opt. Updated both overrides and checked their database paths and the worker heartbeat. A 200 on /health alone had concealed the missing /version. The final tag check remains open.

### Team domain · Gia An · 22 December 2026

- Changed — Codex configured the team Worker and Nginx for [LeeTKOB](https://leetkob.judge-labs.workers.dev/). The public SHA matched `5c95044`. A synthetic student signed in, read the session and signed out. Replaying the expired cookie returned 401. The test account was deactivated. The viewer read the earlier sandbox trace and received 401 on the accounts route.
- Rejected — Testing /health alone missed a 403 on same-origin sign-in. The first Nginx map exceeded the default hash bucket size. Restored the previous configuration, switched to an anchored match, verified the configuration and tested both legacy web redirects.

## PA5 browser test after merging PR #9

- Tool — Codex inspected the [failed main run](https://github.com/bingsu1103/leetkob/actions/runs/50459932015/job/155696964465). Playwright matched both the preflight warning and the missing acknowledgement after the first open request.
- Changed — Require the retry instruction in the alert before clicking Open again. The existing warning alone could previously satisfy the assertion before the request finished. Keep the visibility, retry and no-extra-write checks.

## PA5 logs, metrics, traces and read-only dashboard

Tool: Claude Code (Claude Opus 5.5), 19 December 2026, for Nhật Đạt. Failing tests were committed before each implementation on feat/pa5-observability.

- Changed — Linked the submission ID from the HTTP receipt through the queue, sandbox, hard rules, every model call and the saved verdict. Added JSON logs, `/ops/metrics`, the SLO alert with stored history, a signed read-only viewer code and the dashboard.
- Changed — Evaluate the SLO in the API process rather than the worker, so a stopped worker still raises the alert. [The test](test/operations-slo.test.ts) fires it with no worker running.
- Rejected — Adding a viewer role to the shared identity parser would have made every existing endpoint decide what a viewer may do. The role exists only in the operations controller. [The test](test/operations-viewer.test.ts) checks that other endpoints answer a viewer code exactly as they answer an anonymous request.
- Changed after verification — Running the built app with synthetic data showed problems the tests had missed. Queue age read as 612.967 ms, alert and trace times had no seconds to match against the logs, and tables collapsed on a phone screen. All three were corrected.
- Changed after verification — The first draft of the trace table in PA5.md named a `judge.started` step that does not exist. Searching the event kinds in the code corrected it to `judge.claimed`.
- Rejected — The first dashboard tests rendered the whole App component. CI passed all 468 tests but [failed the coverage thresholds](https://github.com/bingsu1103/leetkob/actions/runs/50491749520/job/155795685341), because importing App counted page components that only Playwright exercises. The thresholds stayed unchanged. Viewer routing moved to [a browser test against the built API](e2e/operations-viewer.spec.ts), and new unit tests cover missing data, failed sources, resolved alerts and chart grouping.

- Changed — Bảo An's run record listed reconciliation counts that only a direct SQLite query could give. `/ops/metrics` now reports duplicate writes per student, reclaims, first and last acceptance, last completion and queue drain for each lab. [The test](test/operations-metrics.test.ts) checks a partial cohort, which has no drain time, and a complete one with a reclaimed job.
- Changed — Added a [drill](docs/operations/slo-alert-drill.md) that stops the worker to fire the alert on the release and later resolves it, with the matching log lines.
- Changed — Added `scripts/package-submission.mjs` for the ZIP. A rehearsal against a throwaway clone and a local-only tag produced an archive with `.git` and ACCESS.md. The same run refused an ACCESS.md that still said TODO. [Unit tests](test/submission-package.test.ts) build their fake keys at runtime so the repository scan does not flag them.

No live model was called. The rehearsal used synthetic events on a disposable local database, so its alert and cost are not release evidence. The production model name and measured lab spend remain to be recorded from the public dashboard.

## PA5 final audit

Tool: Claude Code (Claude Opus 5.6), 22 December 2026, for Nhật Đạt. Three read-only agents reviewed separate criteria. Each finding was checked against the code before any change.

- Changed — The API saw the reverse proxy's address for every visitor, so 20 sign-ins per minute were shared by the whole site and the load cohort could have locked out markers. The API now trusts the loopback proxy. [The test](test/identity-contract.test.ts) also checks that an invented address prefix does not avoid the limit.
- Changed — Published grades and appeal decisions needed a page reload, although FAQ-12 says students see a new grade at once. Both pages now refresh, and the [browser test](e2e/appeal-journey.spec.ts) no longer reloads. The link to an accepted appeal also stays on the grade.
- Changed — One infrastructure failure counted as two retries, and an idle worker could record its claim before the receipt. [Tests](test/operations-metrics.test.ts) cover both. The deployment script gained the backup it only described and now saves the values that rollback reads.
- Rejected — An agent proposed storing a separate completion time because a failed event write could count as an SLO miss. The event is written in the same transaction as the verdict, so the extra column was not added.
- Rejected — An agent proposed an extra lessons section for the post-mortem. The plan asks for seven sections and all seven were present.
- Changed after verification — The first sign-in test failed only because password hashing passed the five-second timeout, which proved nothing about the limit. With an empty body it failed for the expected reason without the fix, then passed with it. The first draft of the deployment script used echo around a command substitution, which would have hidden a failed image lookup from `set -e`.

## PA5 submission check

Tool: Claude Code (Claude Opus 5.6), 23 December 2026, for Nhật Đạt.

- Verified — Recomputed both load runs from the committed files. All 160 receipts appear in the billing rows, and the allowance sums match the reported USD 0.0028325 and USD 0.0028105. The dashboard on the public site shows the same runs.
- Changed after verification — A packaging rehearsal refused a report with a numeric total. The script expected the claim in the second column, but the same assistant had later added an owner column. [The test](test/submission-package.test.ts) now uses the current table, and the rehearsal then produced the ZIP.
- Rejected — A full claim for C2. The assistant had written that the video follows all six steps before anyone had checked it. Sampling frames across the whole recording found no accepted appeal and no refusal for another student's work, and a length of 14:06. The guide now lists what is on screen, and the claim is 16 of 20.
- Rejected — A full claim for C3. Both bursts missed the latency objective we set, so the team claims 18 of 20.

## PA5 C2 and C4 · Nguyễn Bảo An

Codex with Superpowers, 21 December 2026. Work on `feat/pa5-product-load`.

- Changed — The HTTP acceptance test covers two students, publication, ownership, two appeal decisions and the revised grade. Playwright initially failed to find the TA identifier because the detail screen omitted the API's decision author and time. The UI now displays both and the browser test checks them in both roles. All seven browser journeys passed sequentially after one parallel run timed out while closing a browser context.
- Rejected — Reopening a rejected appeal would conflict with [FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14). The test checks the identical retry, the 409 for a changed reason and acceptance of a different deduction. The first comparison assumed deduction order. The HTTP response exposed that assumption, so the test checks the count and each constraint with its amount.
- Changed — A separate operator command provisions synthetic accounts and an echo lab. The API test authenticates all 80 and reads the same lab. The Docker client shares the earlier drill's program and receipt validation, signs in ahead of the burst, retains keys on 429 and observes verdicts over HTTP. Offline tests cover duplicate identities, invalid origins, throttling, malformed verdicts, timeouts and 5xx.
- Rejected — Local bearer tokens and direct SQLite polling would give the marking client capabilities unavailable on HTTPS. The client image contains only the HTTP implementation. Operator-side counts are reconciled separately in the [run record](load/RESULT.md). No live model calls or public load were made.
- Changed after verification — The review workspace timed out under parallel load. A second full run exposed a focus race at the existing assertion in `frontend/test/review-workspace.test.tsx`. React had mounted the next heading but the document body still had focus. The sheet now sets focus in a layout effect before paint. The test and its timeout are unchanged.
- Measured — Two local runs produced 160 distinct receipt IDs and 160 AC results. The Docker client run used two workers and drained in 128.234 seconds compared with 180.193 seconds for the one-worker baseline. The [record](load/RESULT.md) distinguishes the client transports and contains the dashboard image. Neither run verifies the public deployment.

## PA5 OpenCode Go · Gia An

Codex, 22 December 2026.

- Added a direct worker profile for GLM-5.3-Flash with a separate deployment secret, a bounded request, independent balance and allowance reporting, and offline provider tests. Kept 9Router available in code and disabled on the host.
- The first synthetic probe returned HTTP 200 but the adapter rejected it because OpenCode uses `x-opencode-log-id`. A repeat captured provider ID `01a29e88-81db-7111-a17e-d271be4c6dab` and returned pass. A fake response without any request ID still yields unsure. ESLint also caught an unsafe body conversion in the test.

## PA5 live verification · Gia An

Codex, 22 December 2026, on the release branch.

- Changed — The [C2 rehearsal](docs/evidence/pa5-c2.json) initially hit HTTP 409 when publishing after the first student’s reviews. The TA still had two passes to review on the second AC. Completing both allowed publication. The exercise confirmed a deliberate synthetic grading mistake, demonstrated a rejected appeal with no score change and corrected the second deduction from 5 to 8.
- Rejected — A simultaneous batch of 20 login attempts exceeded the public endpoint’s capacity. The [first client](load/evidence/login-aborted.json) lost three connections and the [next](load/evidence/login-503.json) saw eight 503 responses. Neither sent a submission. The revised Docker client shares HTTP/2, signs in five at a time and reserves all initial POST slots before polls. Proxy limits were unchanged. Offline tests check request order and session isolation.
- Measured — GLM-5.3-Flash handled 80 semantic calls for lab `5b1618ae-7296-4c83-bec9-05f12d1b7ec0`. [Worker billing](load/evidence/baseline-billing.json) showed USD 0.0028325 of Go allowance consumed with zero balance debit. [Dashboard metrics](load/evidence/baseline-ops.json) showed USD 0.002846 after per-request rounding, USD 0 reserved and a USD 0.50 cap. The first queue was the bottleneck. The second run used two independent workers with the same limits. See [both runs](load/RESULT.md).
- Checked — Local lint, formatting, type checking and build passed. Running offline Vitest with one worker after parallel timeouts passed 492 tests, with the 48 sandbox cases gated. All ten Playwright journeys passed sequentially using the available Chromium headless shell (build 1259). The Mac sandbox run had 22 failures including timeouts and unexpected TLE verdicts. The initial isolated Linux test unit lacked the worker's Docker group. Giving the temporary test unit the same group as the worker allowed all 540 Vitest cases and 21 load-client checks to pass on EC2 at 16:46 UTC with Docker enabled. The temporary checkout used a private database, no provider key and unchanged tests.
- Verified — [Alert 1](docs/evidence/pa5-slo-alert/alert-fired.json) opened at 16:23 UTC during the first burst. Its [dashboard trace](docs/evidence/pa5-slo-alert/alert-fired.png) and all 20 stored trace IDs matched the first cohort. The [resolution](docs/evidence/pa5-slo-alert/alert-resolved.json) followed at 16:47 UTC. Both [log entries](docs/evidence/pa5-slo-alert/slo.jsonl) matched the stored timestamps within four milliseconds. We used the live burst and a fast recovery submission instead of pausing workers.

## PA5 integration · Gia An

Codex, 23 December 2026 (ICT).

- Changed — Checked the public URL and current release, recorded the remaining work by owner in [the handoff](docs/PA5-PLAN.md), and switched the required constraint evaluation to the same Go profile as the deployment. The workflow passes only the dedicated Go secret to the evaluation step.
- Rejected — Relying on the worker change alone would leave the protected branch evaluation pointing to a stopped router. The workflow and shell preflight both assumed the legacy credential. Offline checks exercise missing and mismatched provider credentials. Both datasets, the published evaluator, thresholds and request-ID audit remain unchanged.
- Changed — The Go catalog lists DeepSeek V4.1 Flash for the demo. Kept GLM pinned for CI and preserved the original load evidence. The catalog has a 2x peak multiplier for DeepSeek. The offline test checks the higher reservation, separate subscription allowance and refusal of a second request when the lab budget would be exceeded.
- Rejected — The first DeepSeek synthetic probe returned HTTP 200 but the line evidence failed validation (provider ID `01a29ec6-5052-7ef0-a625-2fa345b91aac`). We kept the validator and made the DeepSeek instruction explicit about numeric prefixes and empty evidence on pass or unsure. A repeat with the same input and revised instruction returned pass with empty evidence (ID `01a29ec6-c475-7d59-9f2b-f6a38ae6b2a6`). The regression test checks the outgoing instruction.
