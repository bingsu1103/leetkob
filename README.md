# LeeTKOB

LeeTKOB helps a teaching assistant verify, with evidence, that Accepted C++ lab submissions obey the assignment constraints before marks are published. The backend is a layered NestJS API with Express. This repository contains the PA#2 Publish harness and the PA#3 submission judge for team 23120205, 23120207, and 23120231.

## PA#2 scope

- The contract and executable implementation of `POST /labs/{labId}/publish`.
- Contract tests for success, every documented error, cross-class ownership, deadline/review guards, and idempotent retry.
- One local/CI command for lint, formatting, type checking, and tests.

## Requirements and setup

- Node.js 22.x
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

## Development server

```bash
npm run dev
```

The PA#2 harness accepts deterministic test authorization such as `Authorization: Bearer ta:ta-a`; this is explicitly not the production authentication design.

## PA#3 queue, worker and sandbox

Build the C++17 image on a Linux Docker Engine with cgroup v2 and CPU, memory,
swap and PID accounting. Docker Desktop's Linux engine also supports the local
demo when these controllers are enabled.

```bash
docker build --tag leetkob-sandbox:pa3 sandbox
JUDGE_DEMO=1 npm run dev
```

With the worker stopped, submit a synthetic C++ solution to the local demo.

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
For built JavaScript, use `npm run build`, followed by `npm start` and
`npm run start:worker` in separate terminals.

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

## Model data and cost (PA#3 policy)

No model is called in PA#2. For PA#3 the provider/model will be recorded before integration in this README and `AI-LOG.md`. Only the statement, constraints, and code after comments, names, and student IDs are removed may leave the system. Before any real call, the provider account must have a hard monthly cap of **USD 5.00** and the application must enforce a **USD 0.50 per-lab cap** through `MODEL_MONTHLY_SPENDING_CAP_USD` and `MODEL_SPENDING_CAP_USD_PER_LAB`. These are safety ceilings, not cost estimates; the measured cost of one lab will replace this note after PA#3 profiling. Until the provider, model, and measured cost are documented, real model calls are prohibited.

Model credentials live only in the deployment secret store. They must never enter Git history, logs, prompts, or the code-judging sandbox.

## Branch gate

`main` must require the GitHub Actions check named `quality-gate`, require a pull request and one approval, dismiss stale approvals, require conversation resolution, block force pushes/deletion, and apply the rule to administrators. Evidence links belong in `PA2.md`.

## Product sources

- `LeeTKOB — class project brief.pdf` in this repository.
- [LeeTKOB product-owner FAQ](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md), especially FAQ-01 and FAQ-12.
