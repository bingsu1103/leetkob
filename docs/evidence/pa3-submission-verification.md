# PA#3 submission verification

## Deployment and recording

Checked on 2026-11-29 in Asia/Ho Chi Minh.

| Item                                                              | Result                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [Deployment home](https://leetkob.18-143-117-147.sslip.io/)       | HTTP 200 over HTTPS                                                                   |
| [Health endpoint](https://leetkob.18-143-117-147.sslip.io/health) | HTTP 200 with `{"status":"ok"}`                                                       |
| [YouTube recording](https://youtu.be/m8lsUYkk_8U?feature=shared)  | YouTube metadata identifies “Demo PA3 - AWAD - HCMUS” and a duration of 288.1 seconds |

The health check confirms service availability. The scoped accounts require
signed demo codes to verify the login and walkthrough on the public URL.

## Source, local tests and CI

The latest implementation commit before submission documentation is
[`0c39ae8`](https://github.com/bingsu1103/leetkob/commit/0c39ae8092770d40c499f394c83cb2032ea98fdf).
Its [main CI run](https://github.com/bingsu1103/leetkob/actions/runs/46251801166)
completed successfully. The [tag CI run list](https://github.com/bingsu1103/leetkob/actions/workflows/ci.yml?query=branch%3Apa3)
identifies runs for the submission tag.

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
A provider-backed dev-set run with upstream request IDs is pending.
