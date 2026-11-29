# LeeTKOB PA#3 submission

- [Public deployment](https://leetkob.18-143-117-147.sslip.io/)
- [Demo recording](https://youtu.be/m8lsUYkk_8U?feature=shared) (4 minutes 48 seconds)
- [Repository](https://github.com/bingsu1103/leetkob)
- [CI runs for tag `pa3`](https://github.com/bingsu1103/leetkob/actions/workflows/ci.yml?query=branch%3Apa3)
- [Deployment and local verification evidence](docs/evidence/pa3-submission-verification.md)

## Demo access

Sign in on the public deployment with a signed access code. Demo accounts are
seeded with synthetic data. The deployment operator issues the signed codes
for these identities.

| Role    | Demo identity                | Class               |
| ------- | ---------------------------- | ------------------- |
| Admin   | `admin:demo-admin`           | Demo administration |
| TA      | `ta:demo-ta`                 | `demo-class`        |
| TA      | `ta:demo-other-ta`           | `other-demo-class`  |
| Student | `student:demo-student`       | `demo-class`        |
| Student | `student:demo-other-student` | `demo-class`        |

The five signed demo codes are pending. The listed identities identify the
accounts and require signing by the running deployment before use.

For a local run of the same workflow, build the app and the Docker sandbox,
then run the end-to-end script against the bundled dev set.

```bash
npm run build
docker build --tag leetkob-sandbox:pa3 sandbox
node scripts/demo-pa3.mjs dev-set
```

The [lab, review and grade contract](docs/contract/pa3-review.md) describes
the API. The [local demo log](docs/evidence/pa3-model-off/local-demo.txt)
records grading, cross-class denial, and the Publish check.

## Checker and evaluation

The [official dev set](dev-set/) is the byte-for-byte tree from
[upstream commit `552c811`](https://github.com/fithcmus/awad-leetkob-eval/tree/552c811db2d35a23d641bc4fdffc1ac120be1a28).
After installing dependencies and pulling the pinned images, build and run
the offline checker from the repository root.

```bash
npm run build
docker build --network none -f checker/Dockerfile -t leetkob-checker:pa3 .
node checker/run.mjs dev-set /tmp/pa3-predictions.jsonl /tmp/pa3-call-log.jsonl
node dev-set/eval.mjs --data dev-set --predictions /tmp/pa3-predictions.jsonl
```

The checker image disables the model and runs without network access. Use
`MODEL_OFF=1 npm run check:constraints -- dev-set <predictions> [call-log]`
for the host CLI, with output paths outside the dev set.

The [committed model-off run](docs/evidence/pa3-model-off/) contains
predictions, the routing log, and the scorer report. It has **0 wrongful
deductions**, **40.5% violation recall**, and **46.1% unsure** across all
102 pairs. The scorer exited with code 1 because the 47 semantic cases were
unsure. The run decided all 55 ban-list pairs and found all 15 hard-rule
violations with valid evidence. The [five separate cases](eval-cases/) include
traps and an injection case.

The [deployment engineering log](AI-LOG.md#2026-11-29--aws-demo-deployment)
records 9Router activity. A live dev-set evaluation with upstream provider
request IDs and measured cost is pending.
