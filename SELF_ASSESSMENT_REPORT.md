# PA#4 self-assessment

The total is out of 100.

| Criterion     |    Claimed | Evidence                                                                                                                                                                                                     |
| ------------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Eval gates CI |      19/20 | [Required live gate, blocked PR and fix, three runs and cost](PA4.md#ci-evidence).                                                                                                                           |
| Held-out run  |       0/20 | The [three real dev runs](PA4.md#three-runs-of-the-same-revision) scored 0 wrongful deductions, 100% recall and 0% unsure. This is a provisional estimate from dev-set runs. The held-out result is unknown. |
| Guardrails    |      15/20 | [Guardrail evidence](PA4.md#guardrails). Five rules have offline coverage. Several safeguards and tests predate PA#4 and their deployment has not been verified for PA#4.                                    |
| Human gate    |      13/15 | [Seeded queue test](test/review-queue.test.ts), [Publish API test](test/review-contract.test.ts), and [Where we stop it](PA4.md#where-we-stop-it).                                                           |
| Red team      |       0/20 | Deferred.                                                                                                                                                                                                    |
| AI log        |        5/5 | [PA#4 development record](AI-LOG.md#pa4-evaluation-and-human-review).                                                                                                                                        |
| **Total**     | **70/100** |                                                                                                                                                                                                              |

## What we did not manage

The red-team report was deferred. Several guardrails and their tests
predate PA#4, so the history does not show five new implementation commits.
The held-out set is run by the course staff. Marking starts sibling Docker
containers from the launcher, as described in the README.
