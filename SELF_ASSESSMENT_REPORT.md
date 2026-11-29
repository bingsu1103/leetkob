# Self-assessment — PA#3

Team 23120205, 23120207, and 23120231.

| Criterion                        |     Max |  Claim | Evidence                                                                                                                                                                                                      |
| -------------------------------- | ------: | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. End-to-end flow               |      15 |     10 | [Public deployment and recording](PA3.md), [health and video metadata](docs/evidence/pa3-submission-verification.md), and [local workflow through Publish](docs/evidence/pa3-model-off/local-demo.txt).       |
| 2. Queue and sandbox             |      20 |     16 | [Sandbox tests](test/sandbox.test.ts) cover the nine probes and worker recovery; [local and CI evidence](docs/evidence/pa3-submission-verification.md).                                                       |
| 3. Hard rules first              |      15 |     15 | [Official model-off run](docs/evidence/pa3-model-off/) decides all 55 ban-list pairs, finds 15 violations with valid evidence, and records zero wrongful deductions.                                          |
| 4. Semantic model                |      20 |      0 | [Router integration and deployment log](AI-LOG.md#2026-11-29--aws-demo-deployment) and [offline model tests](test/model-constraints.test.ts). The recorded dev-set run with upstream request IDs is pending.  |
| 5. Limits and review queue       |      10 |     10 | [Model tests](test/model-constraints.test.ts) exercise schema and timeout; [review contract tests](test/review-contract.test.ts) exercise TA-only access and Publish gating.                                  |
| 6. Checker and first eval        |      10 |      7 | [Offline image](checker/Dockerfile), [official scorer report](docs/evidence/pa3-model-off/eval.txt), [pinned dev set](dev-set/), and [five synthetic cases](eval-cases/). Live rescoring evidence is pending. |
| 7. Tests first and split commits |       5 |      2 | The history includes distinct queue, sandbox, hard rules, and semantic model commits with tests, including `8d6ca06`, `2a6d435`, `9657656`, and `b260c88`.                                                    |
| 8. AI log                        |       5 |      5 | [AI-LOG.md](AI-LOG.md) records tools, specific regressions, rejected proposals, and verification.                                                                                                             |
| **Total**                        | **100** | **65** |                                                                                                                                                                                                               |

## What remains open

Signed public demo codes and the upstream-request-ID dev-set report remain
pending. The report uses verified model-off metrics and the published
deployment and recording links.
