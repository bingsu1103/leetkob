# Self-assessment draft — PA#3

Local assessment draft. Final submission points depend on the actual
tag, CI, deployment, and recorded provider run.

| Criterion                        |     Max | Draft claim | Evidence                                                                                                                                                                                                  |
| -------------------------------- | ------: | ----------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. End-to-end flow               |      15 |          10 | [Local demo](PA3.md#run-the-local-flow) creates the official lab via HTTP and judges three submissions, shows the TA review view, and checks cross-class 404.                                             |
| 2. Queue and sandbox             |      20 |          16 | [Sandbox tests](test/sandbox.test.ts) cover nine probes and worker recovery locally. [CI configuration](.github/workflows/ci.yml) enables the Docker suite, with the tag run pending.                     |
| 3. Hard rules first              |      15 |          15 | [Model-off evidence](docs/evidence/pa3-model-off/) has 55/55 decided ban-list pairs, 15 violations with valid evidence, and 0 wrongful deductions.                                                        |
| 4. Semantic model                |      20 |           0 | [Provider and budget tests](test/model-constraints.test.ts) use fake responses and offline transport. The live provider run is pending.                                                                   |
| 5. Limits and review queue       |      10 |          10 | [Model tests](test/model-constraints.test.ts) cover invalid schema and timeout; [review contract tests](test/review-contract.test.ts) verify TA-only visibility, evidence validation, and Publish gating. |
| 6. Checker and first eval        |      10 |           7 | [Offline image](checker/Dockerfile), [first offline run](docs/evidence/pa3-model-off/), and [five synthetic cases](eval-cases/). Live rescoring evidence is pending.                                      |
| 7. Tests first and split commits |       5 |           2 | Sandbox, queue and hard rules have distinct commits. The later local commits group the model, judging output, review workflow, and offline checker with their tests.                                      |
| 8. AI log                        |       5 |           5 | [AI-LOG.md](AI-LOG.md) records concrete decisions, regressions, and checks.                                                                                                                               |
| **Total**                        | **100** |      **65** | Provisional local assessment.                                                                                                                                                                             |

## Pending evidence

Live model requests and a measured cost profile, public deployment and video,
tag CI, and the submission archive remain pending.
