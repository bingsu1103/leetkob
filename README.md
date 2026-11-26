# LeeTKOB

LeeTKOB helps a teaching assistant verify, with evidence, that Accepted C++ lab submissions obey the assignment constraints before marks are published. This repository contains a NestJS API, a React frontend and the PA#3 submission judge for team 23120205, 23120207, and 23120231.

## PA#2 scope

- The contract and executable implementation of `POST /labs/{labId}/publish`.
- Contract tests for success, every documented error, cross-class ownership, deadline/review guards, and idempotent retry.
- One local/CI command for lint, formatting, type checking, and tests.

## Requirements and setup

- Node.js 22.12 or a later Node 22 release
- npm 10.x

```bash
npm ci
cp .env.example .env
```

The current contract tests need no environment values and never contact a real model.

## Quality commands

Run exactly the same commands locally and in `.github/workflows/ci.yml`:

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
```

Or run the complete local gate with `npm run check`. `npm test` enforces coverage thresholds in addition to running tests.

## Architecture

The application is split into a NestJS backend in `backend/`, a React frontend in
`frontend/`, and a separate judging worker. Nest uses the Express HTTP adapter.
The API and worker share SQLite, and Docker isolates the compiler and student
programs. The backend groups code by feature. Within each feature,
Presentation, Application, Domain and Infrastructure separate responsibilities.
See [the backend structure and submission flow](docs/architecture.md).

The local demo uses deterministic authorization, such as
`Authorization: Bearer student:demo-student`.

## PA#3 queue, worker and sandbox

Build the C++17 image on a Linux Docker Engine with cgroup v2 and CPU, memory,
swap and PID accounting. Docker Desktop's Linux engine also supports the local
demo when these controllers are enabled.

```bash
docker build --tag leetkob-sandbox:pa3 sandbox
JUDGE_DEMO=1 npm run dev
```

In a second terminal, run `npm run dev:web` and open
`http://127.0.0.1:5173`. The form is prefilled with a synthetic echo solution.
Submit with the worker stopped to see the queued state, then start
`npm run dev:worker` in a third terminal. The browser polls and displays the
overall and per-test verdicts.

The same demo works through the HTTP API.

```bash
curl -i http://127.0.0.1:3000/labs/demo-echo/submissions \
  -H 'Authorization: Bearer student:demo-student' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: echo-1' \
  --data '{"source":"#include <iostream>\nint main(){int n;std::cin>>n;std::cout<<n<<"\\n";}"}'
```

The API returns a `202` receipt with status `queued` and a `Location` header.
Start the independent worker in a second terminal with `npm run dev:worker`.
Poll the path from `Location` with the same student token to see the result.
For the built application, run `npm run build` followed by
`JUDGE_DEMO=1 npm start` and `npm run start:worker` in separate terminals.
Nest serves the compiled React frontend at `http://127.0.0.1:3000`.

The API and worker share `tmp/judge/submissions.sqlite` by default. If setting
`JUDGE_DB_PATH`, point both processes to the same file on a local filesystem.
`JUDGE_DOCKER_HOST` defaults to `unix:///var/run/docker.sock` and is used by the
worker's Docker client. The demo's lab and enrollment are seeded only when
`JUDGE_DEMO=1` on a loopback listener.

The worker claims submissions with a 60-second lease renewed while it runs.
An expired job can be claimed again. Only the worker with the current
claim can commit the result, and a judged submission cannot be overwritten.
For the HTTP interface, see [the submission contract](docs/contract/submissions.md).

Compilation and each test run use separate containers. The worker streams
source and inputs over stdin and compares stdout byte for byte with the
expected output. The default CPU budget raises `SIGXCPU` at 1 second and
enforces a 2-second hard ceiling per process. The worker forcibly removes
the runtime container at 3 seconds or after 1 MiB of combined stdout and
stderr. An in-container timer also bounds execution if the worker dies.
The other limits include 256 MiB of RAM with no swap, at most 16 processes
and threads, an unprivileged UID/GID, and a read-only root filesystem with
private tmpfs for build artifacts. The image and Docker client use separate
build and runtime contexts from the API and its credentials.

`npm run check` runs the offline gate after dependencies are installed. For
the real Docker tests, build the toolchain above and run
`JUDGE_SANDBOX_TEST=1 npm test`. CI builds the image and enables these tests,
including for the `pa3` tag.

## PA#3 hard rules for Accepted submissions

The worker snapshots lab constraints with each submission and checks them
after an `AC` verdict. The GCC plugin reads resolved C++ declarations and
statement nodes inside the existing Docker sandbox. It matches backticked
names in `Do not use` and `Do not call` constraints and records exact source
lines. It resolves direct calls and local function pointers with an unchanged
initializer. More general indirect targets may remain unresolved. The student status API exposes the judging verdict. Constraint
decisions are stored privately for the TA review integration.

Reproduce the hard-rule run using the
[official dev set](https://github.com/fithcmus/awad-leetkob-eval).

```bash
git clone https://github.com/fithcmus/awad-leetkob-eval.git /tmp/leetkob-eval
git -C /tmp/leetkob-eval checkout --detach 552c811db2d35a23d641bc4fdffc1ac120be1a28
docker build --tag leetkob-sandbox:pa3 sandbox
MODEL_OFF=1 npm run check:constraints -- /tmp/leetkob-eval /tmp/leetkob-predictions.jsonl /tmp/leetkob-call-log.jsonl
node /tmp/leetkob-eval/eval.mjs --data /tmp/leetkob-eval --predictions /tmp/leetkob-predictions.jsonl
```

The checker reads problem constraints and C++ source. It leaves the original
dataset and labels intact. The call log records routing decisions and whether
a model was called. A unit test uses a fake model to verify that only semantic
constraints can reach the model route.

The model-off run decided **55/55 ban-list pairs**, caught **15/15 hard-rule
violations** with accepted evidence, and had **0 wrongful deductions**. It
made **0 model calls** and returned `unsure` for all 47 semantic pairs. For the
whole set the scorer reports 40.5% recall and 46.1% unsure and exits with code
`1`, as the aggregate thresholds include semantic constraints.

## Model data and cost (PA#3 policy)

No model is called in PA#2. For PA#3 the provider/model will be recorded before integration in this README and `AI-LOG.md`. Only the statement, constraints, and code after comments, names, and student IDs are removed may leave the system. Before any real call, the provider account must have a hard monthly cap of **USD 5.00** and the application must enforce a **USD 0.50 per-lab cap** through `MODEL_MONTHLY_SPENDING_CAP_USD` and `MODEL_SPENDING_CAP_USD_PER_LAB`. These are safety ceilings, not cost estimates; the measured cost of one lab will replace this note after PA#3 profiling. Until the provider, model, and measured cost are documented, real model calls are prohibited.

Model credentials live only in the deployment secret store. They must never enter Git history, logs, prompts, or the code-judging sandbox.

## Branch gate

`main` must require the GitHub Actions check named `quality-gate`, require a pull request and one approval, dismiss stale approvals, require conversation resolution, block force pushes/deletion, and apply the rule to administrators. Evidence links belong in `PA2.md`.

## Product sources

- `LeeTKOB — class project brief.pdf` in this repository.
- [LeeTKOB product-owner FAQ](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md), especially FAQ-01 and FAQ-12.
