# Self-assessment — PA#3

Submitted by:

- 23120205 — Ngô Gia An
- 23120207 — Nguyễn Bảo An
- 23120231 — Trương Nhật Đạt

Team's total claim: **100 / 100**

| Criterion                        |     Max |   Claim | Evidence                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | ------: | ------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. End-to-end flow               |      15 |      15 | [Public HTTPS walkthrough](docs/evidence/pa3-submission-verification.md#public-https-walkthrough) verifies three official submissions from queued to AC, TA review evidence and deductions, and cross-class 404. [Deployment and recording](PA3.md).                                                                                             |
| 2. Queue and sandbox             |      20 |      20 | [Sandbox tests](test/sandbox.test.ts) cover all nine probes and worker recovery. [CI for the submission tag](https://github.com/bingsu1103/leetkob/actions/workflows/ci.yml?query=branch%3Apa3) builds the image and runs these tests.                                                                                                           |
| 3. Hard rules first              |      15 |      15 | [Model-off evidence](docs/evidence/pa3-model-off/) decides 55/55 ban-list pairs, finds 15 violations with valid evidence, and records zero wrongful deductions. The [live routing log](docs/evidence/pa3-live-9router/call-log.jsonl) confirms zero hard-rule model calls.                                                                       |
| 4. Semantic model                |      20 |      20 | [Real-model evidence](docs/evidence/pa3-live-9router/) records 47 provider request IDs, sanitized prompts, tokens, latency, estimated costs and predictions. [README](README.md#model-data-and-cost-pa3-policy) and [AI log](AI-LOG.md#2026-11-29--upstream-audit-and-pa3-real-model-evaluation) include the cost arithmetic for 80 submissions. |
| 5. Limits and review queue       |      10 |      10 | [Model tests](test/model-constraints.test.ts) verify schema and timeout handling. [Review contract tests](test/review-contract.test.ts) cover TA-only access, evidence and the Publish gate. The [public check](docs/evidence/pa3-submission-verification.md#public-https-walkthrough) verifies student and cross-class responses.               |
| 6. Checker and first eval        |      10 |      10 | [Offline checker image](checker/Dockerfile), [pinned dev set](dev-set/), [real predictions](docs/evidence/pa3-live-9router/predictions.jsonl), the [official scorer result](docs/evidence/pa3-live-9router/eval.txt), and [five separate labelled cases](eval-cases/). The local re-score matched the committed metrics.                         |
| 7. Tests first and split commits |       5 |       5 | Queue, sandbox, hard rules and semantic model tests landed with the respective behavior in `8d6ca06`, `2a6d435`, `9657656` and `b260c88`. The later hardening commit `63daa44` combines several parts.                                                                                                                                           |
| 8. AI log                        |       5 |       5 | [AI-LOG.md](AI-LOG.md) records tools, specific regressions, approaches rejected, and the verification results.                                                                                                                                                                                                                                   |
| **Total**                        | **100** | **100** |                                                                                                                                                                                                                                                                                                                                                  |

## What we did not manage

The historical hardening commit combines changes to judging, reviews,
hard rules and authentication. The team claims five points for this row.
The grader may reduce the mark for the combined commit.

## What we would do differently

Test the router for upstream request-ID propagation before integrating it
into the live checker. Separate each security improvement into a commit with
its own regression test when making the change.
