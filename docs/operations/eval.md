# Checker evaluation in CI

The offline gate runs the checker against a reviewed dataset and runs the
[published scorer](../../dev-set/eval.mjs) on the predictions it just generated.
Use the [published dev set](../../dev-set/) and the
[separate synthetic cases](../../eval-cases/) in separate invocations so one
dataset's result cannot mask another's.

## Run the gate

Use Node.js 22, the application's build, and the offline checker image. The
image build uses the pinned base images from the
[offline checker setup](../../README.md#pa3-offline-checker-image).

```bash
npm run build
docker build --network none -f checker/Dockerfile -t leetkob-checker:pa3 .
report_dir=$(mktemp -d)
node scripts/run-ci-eval.mjs --data dev-set --report "$report_dir/dev-set.json" --repeats 3
node scripts/run-ci-eval.mjs --data eval-cases --report "$report_dir/eval-cases.json" --repeats 3
```

Run each dataset in its own CI matrix entry so both execute if one fails. Archive
each aggregate JSON report even after a failure and preserve the command's exit
status. The report directory must exist and sit outside the datasets. Use a
fresh directory for each job. The command records Git HEAD and the package
version by default. A CI job can pass `--commit` with its full Git SHA and
`--checker-version` with its release version.

| Exit | Meaning                                                                            |
| ---- | ---------------------------------------------------------------------------------- |
| `0`  | Every run has 0 wrongful deductions, at least 90% recall, and at most 20% unsure.  |
| `1`  | A run completed but failed a scorer threshold.                                     |
| `2`  | The checker, predictions, audit, scorer, or report failed validation or execution. |

The model-off baseline exits `1` for both datasets. In three local runs per
dataset, no pair changed verdict, no model was called, and there were no wrongful
deductions. The checker abstains on semantic constraints when models are
disabled.

| Dataset      | Recall        | Unsure         |
| ------------ | ------------- | -------------- |
| `dev-set`    | 40.5% (15/37) | 46.1% (47/102) |
| `eval-cases` | 42.9% (3/7)   | 50.0% (5/10)   |

Run `npm run test:backend -- test/ci-eval-gate.test.ts` to verify the pass and
fail paths with a temporary synthetic checker and scorer. The test requires no
credentials or Docker.

## Read the report

The aggregate report records the dataset, commit, checker version, run timestamp,
exit code, and numeric metrics. Recall uses `caught / violationLabels` and the
unsure rate uses `unsure / pairs`. Cost is zero after the runner verifies a
complete offline audit. A `null` metric or cost means that value could not be
verified. The optional `failure` identifies the failed stage for exit `2`.

With `--repeats 3`, the runner generates three independent prediction files. The
report presents the most recent run at the worst exit status, and `repeatSummary`
lists all three runs in order with their costs. `changedPairs` counts each
solution and constraint pair whose verdict changed across the three runs once.
The recall and unsure ranges show the minimum and maximum observed values. An
invalid run leaves these three stability measures unavailable.

Predictions, audit records, and scorer detail stay in temporary storage. The
archivable report contains only aggregates and fixed failure codes. Keep the
reviewed datasets and scorer byte-for-byte intact when maintaining the gate.

## Provider-backed runs

The CI wrapper forces `MODEL_OFF=1` and starts the checker without inherited
provider credentials. Follow the [model data and cost policy](../../README.md#model-data-and-cost-pa3-policy)
for a separate, approved provider-backed run. Keep any provider credentials
within that job's approved secret scope. Run fork checks with the offline gate
and repository read permissions.
