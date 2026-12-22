This was a deliberate fault-injection rehearsal in CI on [PR #8](https://github.com/bingsu1103/leetkob/pull/8).

# Semantic violations disappeared before review

## 1. Summary

The checker replaced every model violation with an uncertain decision after the provider returned. The ordinary quality gate passed, but the independent evaluation caught a drop from 37 to 15 detected violations out of 37 and the team reverted the injected change.

## 2. Impact

One evidence branch and its evaluation were affected for 7 minutes 11 seconds from the injected commit to successful verification. The published evaluation missed 22 violations (recall 40.5%). The rehearsal stayed in CI, affected zero live students and changed zero published marks. The missed cases are evaluation labels, not student grades.

## 3. Timeline

All times are on 1 December 2026 in ICT (UTC+07:00). Commit times are committer times. CI times are step or job completion times.

| Time     | Evidence and observation                                                                                                                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 23:31:00 | [777a620](https://github.com/bingsu1103/leetkob/commit/777a620c9d1e11fd94c5ec7a04c9c61efa49d788) injected the transformation into the semantic branch.                                                                                                                                                  |
| 23:32:43 | [quality-gate](https://github.com/bingsu1103/leetkob/actions/runs/46692144438/job/142802154432) passed on the faulty revision.                                                                                                                                                                          |
| 23:34:10 | [Step 9, generate and evaluate predictions](https://github.com/bingsu1103/leetkob/actions/runs/46692143660/job/142802141985#step:9:1) failed. [Recorded comparison](../../PA4.md#ci-evidence) shows 15/37 against the [green baseline](https://github.com/bingsu1103/leetkob/actions/runs/46691909992). |
| 23:34:14 | [constraint-eval](https://github.com/bingsu1103/leetkob/actions/runs/46692143660/job/142802141985) finished red. The required check blocked the PR.                                                                                                                                                     |
| 23:34:57 | [e1c94c5](https://github.com/bingsu1103/leetkob/commit/e1c94c5a721d9926d5f0d846a2c35d605dbc2912) reverted the transformation.                                                                                                                                                                           |
| 23:38:11 | [Fresh evaluation](https://github.com/bingsu1103/leetkob/actions/runs/46692946801/job/142805046143) passed on the revert.                                                                                                                                                                               |

## 4. Detection

The first machine-verifiable failure came 3 minutes 10 seconds after injection. The proposed 60-second judge latency alert would miss this failure. A wrong decision can be stored on time. A rise in the unsure share would be a useful clue, but only a known expected verdict can distinguish this regression from legitimate uncertainty.

## 5. Root cause

The injected branch ran after a successful model response and before appending the decision. It mapped violation to unsure, emptied evidence and set the reason to model-unsure. Both shapes are valid, so schema validation could succeed. Hard rules use a separate branch. The evaluation compared the final decisions to labels, exposing the information loss across the application boundary. See the [three inserted lines](https://github.com/bingsu1103/leetkob/commit/777a620c9d1e11fd94c5ec7a04c9c61efa49d788) and [current checker](../../backend/src/constraints/application/check-constraints.use-case.ts).

## 6. Fix and verification

The [revert](https://github.com/bingsu1103/leetkob/commit/e1c94c5a721d9926d5f0d846a2c35d605dbc2912) restored the original checker. Running `git diff --exit-code 777a620c^ e1c94c5a` produced no changes across the whole tree, including the evaluator and labels. The [post-fix job](https://github.com/bingsu1103/leetkob/actions/runs/46692946801) then passed. These evidence commits are on the rehearsal branch. Use the linked PR for history outside main.

## 7. Follow-up

| Owner    | Status | Action and check                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gia An   | Done   | Added a [deterministic regression test](../../test/semantic-recall.test.ts) for the ordinary quality gate in [e3d3cb8](https://github.com/bingsu1103/leetkob/commit/e3d3cb82ad379ea3876ebbfb4e15da5eadde0ab4) on 19 December 2026. With the historical faulty checker in an isolated copy the test received unsure instead of violation. On the restored implementation it passed with the exact evidence. Run `npm run test:backend -- test/semantic-recall.test.ts` without a provider. |
| Nhật Đạt | Done   | The [PA5 dashboard](../../PA5.md#operations-and-load) shows the unsure fraction for a chosen time window since [4307ac3](https://github.com/bingsu1103/leetkob/commit/4307ac34605428b2eeb9e5132d74e98e83cbe7e4) on 19 December 2026. The [metrics test](../../test/operations-metrics.test.ts) checks it. Correlate changes with provider failures and budget exhaustion before attributing a spike to checker logic.                                                                     |
