# PA#3 local verification

This workspace is configured for loopback verification. Public deployment,
remote tag CI, recording, and submission are pending. The live evaluation
requires a configured provider project with an enforced spending limit.

## Run the local flow

With Node.js 22 and the Docker sandbox image available, run:

```bash
npm run build
node scripts/demo-pa3.mjs /tmp/leetkob-eval
```

The demo reads the [unchanged public dataset](https://github.com/fithcmus/awad-leetkob-eval/tree/552c811db2d35a23d641bc4fdffc1ac120be1a28),
creates an assigned TA's lab over HTTP, submits three examples while the
worker is stopped, starts the worker, verifies the review and student
views, and checks that Publish requires TA decisions before grades appear.
It writes to a temporary SQLite file. The compiled frontend is served by
the same API.

Verification on Node.js 22.23.5 passed `npm run build` and
`npm run check` with 89 tests. The Docker-enabled gate passed 114 tests
across 18 suites.

For manual use, run `JUDGE_DEMO=1 MODEL_OFF=1 npm start` and
`MODEL_OFF=1 npm run start:worker` in separate terminals. These bearer token
values are synthetic and valid only for local development.

| Role    | Token value                  | Class                                                      |
| ------- | ---------------------------- | ---------------------------------------------------------- |
| Admin   | `admin:demo-admin`           | Recognized role; outside class-scoped TA/student workflows |
| TA      | `ta:demo-ta`                 | `demo-class`                                               |
| TA      | `ta:demo-other-ta`           | `other-demo-class`                                         |
| Student | `student:demo-student`       | `demo-class`                                               |
| Student | `student:demo-other-student` | `demo-class`                                               |

The [lab, review and grade contract](docs/contract/pa3-review.md) describes
the API. The [local demo log](docs/evidence/pa3-model-off/local-demo.txt)
records the three `AC` judge results, cross-class denial, and the Publish check. A result can
be Accepted by tests while still violating a constraint. Semantic
`unsure` values in this demo are model-off placeholders for TA review.

## Checker and evidence

```bash
npm run build
docker build --network none -f checker/Dockerfile -t leetkob-checker:pa3 .
node checker/run.mjs /tmp/leetkob-eval /tmp/pa3-predictions.jsonl /tmp/pa3-call-log.jsonl
node /tmp/leetkob-eval/eval.mjs --data /tmp/leetkob-eval --predictions /tmp/pa3-predictions.jsonl
```

The image runs with the model off. For the host CLI, explicitly set
`MODEL_OFF=1 npm run check:constraints -- <dataset> <predictions> [call-log]`.
The [model-off evidence folder](docs/evidence/pa3-model-off/) contains
generated predictions, routing logs, and the official scorer report. The
official full-set results were 0 wrongful deductions, 40.5% violation
recall, and 46.1% unsure. The scorer returned 1. All 55 ban-list pairs
were decided and 15 violations had valid evidence.

The [separate synthetic cases](eval-cases/) include traps and an injection
case. Model-off produced 0 wrongful deductions and resolved all five hard
rules while all five semantic pairs remained unsure.

Use [README.md](README.md#model-data-and-cost-pa3-policy) for the provider,
spending and sanitized audit settings before a live evaluation.
