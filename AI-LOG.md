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
