# PA#4 self-assessment

This is the team's provisional rubric-based estimate. The course staff
determines the final score, including the held-out evaluation.

| Criterion     |     Claimed | Evidence                                                                                                                                                                                                             |
| ------------- | ----------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eval gates CI |       20/20 | [Required live gate, blocked PR, fix and repeat-run evidence](PA4.md#ci-evidence).                                                                                                                                   |
| Held-out run  |       20/20 | Estimate based on [three live dev-set runs](PA4.md#three-runs-of-the-same-revision): 100% recall, zero wrongful deductions and 0% unsure. The held-out score depends on the course run and its Docker/model access.  |
| Guardrails    |       20/20 | [Five fake-model checks and their scoped history](PA4.md#guardrails). Existing spend limits are covered by a new fake-model-to-TA API check. The graders' deployment injection cases are still to be run.            |
| Human gate    |       15/15 | [Seeded sample](test/review-queue.test.ts), [direct Publish API tests](test/review-contract.test.ts), and [Where we stop it](PA4.md#where-we-stop-it).                                                               |
| Red team      |       20/20 | [Eleven reproducible attacks across all five categories](docs/red-team/23120205-23120207-23120231.md), including code-audit checks, live sandbox/injection/cost-cap probes, and direct Publish/authorization checks. |
| AI log        |         5/5 | [PA#4 development record](AI-LOG.md#pa4-evaluation-and-human-review).                                                                                                                                                |
| **Total**     | **100/100** |                                                                                                                                                                                                                      |

## Scope of verification

The team ran the public dev set and its own cases. Course staff runs the
held-out set and its private deployment cases. The marking launcher uses
sibling Docker containers so compiler analysis has no network or model
credentials. See [the runtime requirements](README.md#pa4-evaluation-and-marking).
