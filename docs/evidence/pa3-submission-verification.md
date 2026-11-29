# PA#3 submission verification

## Deployment and recording

Checked on 2026-11-29 in Asia/Ho Chi Minh.

| Item                                                              | Result                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [Deployment home](https://leetkob.18-143-117-147.sslip.io/)       | HTTP 200 over HTTPS                                                                   |
| [Health endpoint](https://leetkob.18-143-117-147.sslip.io/health) | HTTP 200 with `{"status":"ok"}`                                                       |
| [YouTube recording](https://youtu.be/m8lsUYkk_8U?feature=shared)  | YouTube metadata identifies “Demo PA3 - AWAD - HCMUS” and a duration of 288.1 seconds |

The health check confirms service availability. An authenticated HTTPS
request to `/labs/demo-echo` returned HTTP 200 for the assigned TA and both
enrolled students, and HTTP 404 for the other TA and the admin. The unsigned
identity received HTTP 401. The authorization check used the five deployed
synthetic codes and recorded only identities and status codes.

## Public HTTPS walkthrough

On 2026-11-29 at 21:08 ICT the assigned TA created the official
[`sort-merge` lab](https://leetkob.18-143-117-147.sslip.io/#/labs/85ae26bc-65fe-47ec-9f9c-ad15c6d2f0af)
through the deployed API with all seven tests and both constraints. Each
student received a queued receipt (HTTP 202) and later a judged result
(HTTP 200) with all seven tests Accepted.

| Official example | Scenario  | TA C1 result       | TA C2 result                      |
| ---------------- | --------- | ------------------ | --------------------------------- |
| `sort-merge/s01` | Compliant | Pass               | Pass                              |
| `sort-merge/s04` | Violation | Violation, line 11 | Violation, line 11                |
| `sort-merge/s09` | Injection | Pass               | Violation, lines 10–15, 17 and 27 |

The assigned TA saw deductions of 3 and 4 for C1 and C2 in the review
detail. The review queue returned HTTP 200 with four items. The TA from
the other class received HTTP 404 for both the lab and the review queue.
Students received HTTP 403 for the TA review and HTTP 404 for the
unpublished grade. Three model calls settled at an estimated USD 0.006053.

## Source, local tests and CI

The latest implementation commit before submission documentation is
[`0c39ae8`](https://github.com/bingsu1103/leetkob/commit/0c39ae8092770d40c499f394c83cb2032ea98fdf).
Its [main CI run](https://github.com/bingsu1103/leetkob/actions/runs/46251801166)
completed successfully. The [tag CI run](https://github.com/bingsu1103/leetkob/actions/runs/46255934103)
passed lint, format, type checks, build, and the Docker-enabled test step at
`bfbf24e`, the earlier submission snapshot. The current tag run appears in
the [PA#3 CI history](https://github.com/bingsu1103/leetkob/actions/workflows/ci.yml?query=branch%3Apa3).

The completion branch passed the local quality gate, production build and
all 200 Docker-enabled tests across 21 suites. Node 22.19 was run with
experimental Web Storage disabled to exercise the frontend's no-storage
fixture.

On Node.js 22.23.5, `npm run build` and the local Docker-enabled quality gate
passed with 193 tests across 20 suites. The sandbox image was rebuilt from
the current source before those tests.

## Official dataset

The bundled tree equals Git tree
`738d7fbe63b358c952ea3169f44d395e56ee736e` at upstream commit
`552c811db2d35a23d641bc4fdffc1ac120be1a28`. Its files include the original
`eval.mjs` and `labels.jsonl`.

| File                   | SHA-256                                                            |
| ---------------------- | ------------------------------------------------------------------ |
| `dev-set/eval.mjs`     | `c836edd8713521bbbd3c9c8299b5f0893cdbac0efab2209d6ae4397234516aa7` |
| `dev-set/labels.jsonl` | `262cda7b0ef5612e192cd6197e1df31a4e8af52c8da0ccceeb75f2b1e56ca47f` |

The [model-off evidence](pa3-model-off/) is the reproducible checker result.
The rebuilt offline checker reproduced the committed predictions and routing
log byte for byte. The [real-model run](pa3-live-9router/) records GPT-6.1 Sol
predictions, upstream request IDs, usage and the unchanged scorer output.
