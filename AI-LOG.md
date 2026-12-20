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

## PA5 logs, metrics, traces and read-only dashboard

Tool: Claude Code (Claude Opus 5.5), 19 December 2026, for Nhật Đạt. Failing tests were committed before each implementation on feat/pa5-observability.

- Changed — Linked the submission ID from the HTTP receipt through the queue, sandbox, hard rules, every model call and the saved verdict. Added JSON logs, `/ops/metrics`, the SLO alert with stored history, a signed read-only viewer code and the dashboard.
- Changed — Evaluate the SLO in the API process rather than the worker, so a stopped worker still raises the alert. [The test](test/operations-slo.test.ts) fires it with no worker running.
- Rejected — Adding a viewer role to the shared identity parser would have made every existing endpoint decide what a viewer may do. The role exists only in the operations controller. [The test](test/operations-viewer.test.ts) checks that other endpoints answer a viewer code exactly as they answer an anonymous request.
- Changed after verification — Running the built app with synthetic data showed problems the tests had missed. Queue age read as 612.967 ms, alert and trace times had no seconds to match against the logs, and tables collapsed on a phone screen. All three were corrected.
- Changed after verification — The first draft of the trace table in PA5.md named a `judge.started` step that does not exist. Searching the event kinds in the code corrected it to `judge.claimed`.
- Rejected — The first dashboard tests rendered the whole App component. CI passed all 468 tests but [failed the coverage thresholds](https://github.com/bingsu1103/leetkob/actions/runs/50491749520/job/155795685341), because importing App counted page components that only Playwright exercises. The thresholds stayed unchanged. Viewer routing moved to [a browser test against the built API](e2e/operations-viewer.spec.ts), and new unit tests cover missing data, failed sources, resolved alerts and chart grouping.

No live model was called. The rehearsal used synthetic events on a disposable local database, so its alert and cost are not release evidence. The production model name and measured lab spend remain to be recorded from the public dashboard.
