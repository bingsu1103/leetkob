# Web · AI log

## Nguyễn Bảo An · WEB-05, WEB-06 and WEB-07

Codex with Superpowers, 21 December 2026.

- Changed — Unified both lab authoring routes and added a confirmation for unsaved changes. Playwright exercised the class picker, cancellation, draft reload, student preview and opening the lab.
- Changed — Added optional difficulty and topics to the existing lab definition. The API counts each student's latest attempt across the class. Contract tests cover a later non-AC attempt, filters, pagination and draft visibility. React renders a limited Markdown subset with literal HTML.
- Changed — Added per-tab source drafts, file replacement confirmation and deadline feedback. Component tests caught a late file read after navigation and a stale save during logout. The editor now ignores late reads and invalidates pending writes on session changes.
- Rejected — Comparing only the account ID on focus missed a replacement session for the same user. Review and regression tests showed old source could survive in pending retries. Session expiry now scopes both drafts and retries. A second regression test keeps a removed topic visible while its filter is still active.
- Changed after verification — TypeScript caught callers that still pass legacy access tokens to the retry helpers. Both session forms remain supported. The mobile browser check exposed an unreadable hour count for distant deadlines, so the countdown displays whole days separately.
- Added tests after the first full run passed all cases but missed coverage thresholds. Rendering the whole workspace exposed untested navigation, template and submission paths. The new cases follow both roles through those paths, including failed requests and retries. Coverage thresholds are unchanged.

# PA#5 · AI log

## PA5 release and incident

Tool: Codex, 19 December 2026. Codex checked the release workflow and CI rehearsal for Gia An.

- Changed — Added a build-time Git stamp, public GET /version, a comparison against a supplied Git ref and a deployment and rollback guide. The local production-mode API with a disposable database matched HEAD. Comparing the same API with HEAD^ failed on /version as expected.
- Rejected — The first stamp script checked only git diff HEAD. During implementation git status showed new source files as untracked while git diff --stat omitted them. The script now checks untracked build inputs too. The existing HTTPS host returned 200 for health but 404 for version, so it cannot be recorded as a verified PA5 release.
- Changed — Reconstructed the [incident](docs/postmortem/2026-12-01-semantic-recall.md) from the original commits and CI job times. The ordinary quality gate passed during the injected fault. Added a fake-provider test that failed with model-unsure against the historical faulty checker and passed with exact evidence against the restored checker.
- Rejected — Using job completion as the first failure would put detection four seconds late. Step 9 ended at 23:34:10 ICT and the job at 23:34:14 ICT according to the [failed job](https://github.com/bingsu1103/leetkob/actions/runs/46692143660/job/142802141985).

No live model was called in these checks. Production model name and measured spend for a PA5 lab remain to be recorded from the dashboard.

- Changed after verification — ESLint reported no-undef for the Node globals in verify-release.mjs and require-await for both fake callbacks. Bound the globals explicitly and returned resolved promises from the fakes.

- Changed — Codex archived earlier entries by milestone. A comparison of all 33 original sections checked for omissions and duplicates. The PA5 self-assessment still links to this section.

- Changed — A disposable clone built successfully at 5e3ed8a, then a deliberate TypeScript error (TS2322) stopped the next build. The old dist/revision still identified the previous commit. Codex added a prebuild step to remove that stamp before compilation. The release guide also waits for the API to listen before checking the public SHA.

## PA5 browser test after merging PR #9

- Tool — Codex inspected the [failed main run](https://github.com/bingsu1103/leetkob/actions/runs/50459932015/job/155696964465). Playwright matched both the preflight warning and the missing acknowledgement after the first open request.
- Changed — Require the retry instruction in the alert before clicking Open again. The existing warning alone could previously satisfy the assertion before the request finished. Keep the visibility, retry and no-extra-write checks.

## PA5 C2 and C4 · Nguyễn Bảo An

Codex with Superpowers, 21 December 2026. Work on `feat/pa5-product-load`.

- Changed — The HTTP acceptance test covers two students, publication, ownership, two appeal decisions and the revised grade. Playwright initially failed to find the TA identifier because the detail screen omitted the API's decision author and time. The UI now displays both and the browser test checks them in both roles. All seven browser journeys passed sequentially after one parallel run timed out while closing a browser context.
- Rejected — Reopening a rejected appeal would conflict with [FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14). The test checks the identical retry, the 409 for a changed reason and acceptance of a different deduction. The first comparison assumed deduction order. The HTTP response exposed that assumption, so the test checks the count and each constraint with its amount.
- Changed — A separate operator command provisions synthetic accounts and an echo lab. The API test authenticates all 80 and reads the same lab. The Docker client shares the earlier drill's program and receipt validation, signs in ahead of the burst, retains keys on 429 and observes verdicts over HTTP. Offline tests cover duplicate identities, invalid origins, throttling, malformed verdicts, timeouts and 5xx.
- Rejected — Local bearer tokens and direct SQLite polling would give the marking client capabilities unavailable on HTTPS. The client image contains only the HTTP implementation. Operator-side counts are reconciled separately in the [run record](load/RESULT.md). No live model calls or public load were made.
- Changed after verification — The review workspace timed out under parallel load. A second full run exposed a focus race at the existing assertion in `frontend/test/review-workspace.test.tsx`. React had mounted the next heading but the document body still had focus. The sheet now sets focus in a layout effect before paint. The test and its timeout are unchanged.
- Measured — Two local runs produced 160 distinct receipt IDs and 160 AC results. The Docker client run used two workers and drained in 128.234 seconds compared with 180.193 seconds for the one-worker baseline. The [record](load/RESULT.md) distinguishes the client transports and contains the dashboard image. Neither run verifies the public deployment.
