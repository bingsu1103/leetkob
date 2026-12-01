# PA#4 self-assessment

This is the provisional score for the verified branch. The total is out of 100.

| Criterion     |    Claimed | Evidence                                                                                                                                                                                                                 |
| ------------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Eval gates CI |       0/20 | [PR #7](https://github.com/bingsu1103/leetkob/pull/7) and [workflow](.github/workflows/constraint-eval.yml) exist. The available CI run failed on missing key before real scoring.                                       |
| Held-out run  |       0/20 | The [marking command](README.md#pa4-evaluation-and-marking) wrote all 102 published dev predictions offline, with 40.5% recall and 46.1% unsure. PA#4 live dev results are unavailable to estimate held-out performance. |
| Guardrails    |      15/20 | [Guardrail evidence](PA4.md#guardrails). Five rules have offline coverage. Several safeguards and tests predate PA#4 and their deployment has not been verified for PA#4.                                                |
| Human gate    |      13/15 | [Seeded queue test](test/review-queue.test.ts), [Publish API test](test/review-contract.test.ts), and [Where we stop it](PA4.md#where-we-stop-it).                                                                       |
| Red team      |       0/20 | Deferred.                                                                                                                                                                                                                |
| AI log        |        5/5 | [PA#4 development record](AI-LOG.md#pa4-evaluation-and-human-review).                                                                                                                                                    |
| **Total**     | **33/100** |                                                                                                                                                                                                                          |

## What we did not manage

Live CI scoring and the three-run report, a checker-regression PR with a
fixing commit, the PA#4 deployment and release, and the red-team report are
outstanding. The held-out dataset is run by the course staff.
