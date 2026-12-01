# PA#4 self-assessment

This is the provisional score for the verified branch. The total is out of 100.

| Criterion     |    Claimed | Evidence                                                                                                                                                                                                                  |
| ------------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eval gates CI |       0/20 | [PR #7](https://github.com/bingsu1103/leetkob/pull/7) and [workflow](.github/workflows/constraint-eval.yml) exist. The initial CI run failed on configuration. The three provider-backed EC2 runs are recorded in PA4.md. |
| Held-out run  |       0/20 | The [three real dev runs](PA4.md#three-runs-of-the-same-revision) scored 0 wrongful deductions, 100% recall and 0% unsure. This is a provisional estimate from dev-set runs. The held-out result is unknown.              |
| Guardrails    |      15/20 | [Guardrail evidence](PA4.md#guardrails). Five rules have offline coverage. Several safeguards and tests predate PA#4 and their deployment has not been verified for PA#4.                                                 |
| Human gate    |      13/15 | [Seeded queue test](test/review-queue.test.ts), [Publish API test](test/review-contract.test.ts), and [Where we stop it](PA4.md#where-we-stop-it).                                                                        |
| Red team      |       0/20 | Deferred.                                                                                                                                                                                                                 |
| AI log        |        5/5 | [PA#4 development record](AI-LOG.md#pa4-evaluation-and-human-review).                                                                                                                                                     |
| **Total**     | **50/100** |                                                                                                                                                                                                                           |

## What we did not manage

Live CI scoring, a checker-regression PR with a
fixing commit, the PA#4 deployment and release, and the red-team report are
outstanding. The held-out dataset is run by the course staff.
