#!/usr/bin/env bash
set -euo pipefail
umask 077

report_dir=${1:?Usage: bash scripts/eval-pa4.sh OUTPUT_DIR [REPETITIONS]}
repetitions=${2:-1}
if [[ "$repetitions" != 1 && "$repetitions" != 3 ]]; then
  echo "Use one or three repetitions." >&2
  exit 2
fi
export MODEL_OFF=0 MODEL_AUDIT_REQUIRE_REQUEST_ID=1 MODEL_AUDIT_PROMPTS=0
export MODEL_PROVIDER=${MODEL_PROVIDER:-openai}
if [[ "$MODEL_PROVIDER" == "opencode-go" ]]; then
  : "${OPENCODE_API_KEY:?Configure OPENCODE_API_KEY for OpenCode Go evaluation}"
else
  : "${MODEL_API_KEY:?Configure a server-side evaluation model key}"
fi
export MODEL_MONTHLY_SPENDING_CAP_USD=${MODEL_MONTHLY_SPENDING_CAP_USD:-5}
export MODEL_SPENDING_CAP_USD_PER_LAB=${MODEL_SPENDING_CAP_USD_PER_LAB:-0.50}

mkdir -p "$report_dir"
report_dir=$(cd "$report_dir" && pwd)
ledger=$(mktemp -d)
trap 'rm -rf "$ledger"' EXIT
export JUDGE_DB_PATH="$ledger/budget.sqlite"

failed=0
for ((run = 1; run <= repetitions; run++)); do
  for dataset in dev-set pa4-cases; do
    prefix="$report_dir/$dataset-$run"
    export MODEL_AUDIT_RUN_ID="pa4-$dataset-$run"
    node dist/bootstrap/constraint-dataset.bootstrap.js "$dataset" \
      "$prefix.predictions.jsonl" "$prefix.calls.jsonl"
    if node dev-set/eval.mjs --data "$dataset" \
      --predictions "$prefix.predictions.jsonl" --json "$prefix.metrics.json" \
      > "$prefix.eval.txt"; then
      cat "$prefix.eval.txt"
    else
      status=$?
      cat "$prefix.eval.txt"
      if [[ "$status" != 1 ]]; then exit "$status"; fi
      failed=1
    fi
  done
done
node scripts/summarize-pa4.mjs "$report_dir" "$repetitions" | tee "$report_dir/summary.json"
exit "$failed"
