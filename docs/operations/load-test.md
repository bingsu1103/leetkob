# Submission load test

Run from the LeeTKOB checkout on a machine with Node 22.12 or later, the
existing npm dependencies, and the local Docker judge image. Build the API
and use the default local Docker socket. The benchmark starts its own API
and worker against a fresh SQLite database in a temporary directory.

```sh
npm run build
mkdir -p tmp/submission-load
npm run perf:submissions -- --base-url http://127.0.0.1:0 \
  --deadline 300000 --out tmp/submission-load/baseline.json
npm run perf:submissions -- --base-url http://127.0.0.1:0 \
  --deadline 300000 --out tmp/submission-load/worker-restart.json --restart-worker
```

`--base-url` chooses the fixture's bind address. Use `http://127.0.0.1:0`
or `http://[::1]:0` to let the operating system choose an available port.
An explicit loopback port must be free. The command uses direct local HTTP
connections and does not follow redirects. `--deadline` bounds startup,
requests, and result collection in milliseconds. Fixture teardown can take
up to another 15 seconds while the worker finishes its current operation.
Choose a new path for each `--out`. Reports are aggregate JSON and the
temporary database is removed after the run.

The fixture seeds 80 synthetic students in one lab. Each student sends one
valid C++17 echo submission in the same parallel burst with its own stable
idempotency key. The real API records the submissions and the worker
process uses the existing Docker judge. Model usage is disabled.

For the restart measurement, the first worker claims one job and pauses
before compiling it. The supervisor stops that worker and starts its
replacement. The original 60-second lease still applies. The replacement
can handle other work while the held receipt waits to become eligible
again. The run requires that specific receipt to be reclaimed and
completed once.

## Reading the report

The command exits successfully after observing 80 accepted requests,
80 distinct receipts, and one stored final verdict per receipt. It also
checks each final verdict through the submitting student's HTTP status
route. The echo fixture is expected to return `AC` for all 80 submissions.
When collection reaches its deadline after startup, it writes the
observed counts and returns a nonzero exit status if the run is incomplete.

Every p95 sorts the available observations and selects position
`ceil(0.95 × number of observations)`. The positions are one-based.

| Field           | Measurement                                                                            |
| --------------- | -------------------------------------------------------------------------------------- |
| `p95AcceptMs`   | First HTTP request start to validated `202` receipt in the client.                     |
| `p95QueueMs`    | Database enqueue to first worker claim.                                                |
| `p95JudgeMs`    | Last claim to the final verdict write. This is the successful attempt after a reclaim. |
| `retryCount`    | Additional claims for the distinct accepted receipts.                                  |
| `finalVerdicts` | Counts by final verdict, cross-checked through the HTTP status route.                  |

Timing fields are `null` when no samples exist. Report completeness comes
from the acceptance, distinct receipt, and completion counts. Compare
queue and judge measurements with the same commit, sandbox image ID,
worker configuration, and machine. The proposed pilot target is a receipt
p95 of at most 2 seconds. Record that comparison separately from the
receipt and verdict checks.

## Observed local runs

Both runs on 2026-12-01 used an Apple M2 arm64 host with eight logical CPUs
and 8 GiB RAM, Node 22.23.5, one worker, a 60-second lease, and model
usage disabled. The checkout had uncommitted changes over HEAD
`4953fc6a5e7ea74def4bb72dd8d63ebcab3442d8`. Git reported the workspace as dirty
due to local untracked files and documentation edits. The image was
`leetkob-sandbox:pa3` with ID
`sha256:3613b8c3fd3ac53f1b8d68973f538393f507a50e302027bb75b9ad35a0961dd1`.

| Run (UTC)                | Accepted | Distinct receipts | Final `AC` | Retries | p95 receipt | p95 queue | p95 judge |
| ------------------------ | -------: | ----------------: | ---------: | ------: | ----------: | --------: | --------: |
| Baseline, 11:09:36       |    80/80 |                80 |         80 |       0 |       60 ms | 46,083 ms |    716 ms |
| Worker restart, 11:10:26 |    80/80 |                80 |         80 |       1 |       52 ms | 49,091 ms |    944 ms |

Both commands exited successfully and both receipt p95 values were below
the proposed 2-second pilot target. The complete local reports are
`tmp/submission-load/final-baseline.json` and
`tmp/submission-load/final-worker-restart.json`.
