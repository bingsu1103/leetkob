# LeeTKOB

LeeTKOB helps a teaching assistant verify, with evidence, that Accepted C++ lab submissions obey the assignment constraints before marks are published. This repository contains a NestJS API, a React frontend and the PA#3 submission judge for team 23120205, 23120207, and 23120231.

## PA#5 release

Start with the [release guide](PA5.md): deployment and rollback, the six-step walkthrough with FAQ links, tracing, metrics, the SLO alert and the incident. The [self-assessment](SELF_ASSESSMENT_REPORT.md) maps each criterion to its evidence, [load/](load/README.md) holds the 80-student load client, and the [AI log](AI-LOG.md#pa5-ai-log) records assistant use.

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

After `npm ci`, the default checks and production build run offline. Prepare
the pinned Docker base images before disconnecting to run the sandbox or the
offline checker image.

## Architecture

The application is split into a NestJS backend in `backend/`, a React frontend in
`frontend/`, and a separate judging worker. Nest uses the Express HTTP adapter.
The API and worker share SQLite, and Docker isolates the compiler and student
programs. The backend groups code by feature. Within each feature,
Presentation, Application, Domain and Infrastructure separate responsibilities.
See [the backend structure and submission flow](docs/architecture.md).

The local demo uses deterministic authorization, such as
`Authorization: Bearer student:demo-student`.

A public deployment must set `ACCESS_CODE_SECRET` to a random value of at
least 32 characters in the API's secret store. The API then accepts only
signed access codes and rejects the plain development identities with `401`.
Without a secret the API refuses to start under `NODE_ENV=production` and
ignores identities on requests that carry `X-Forwarded-For` or `Forwarded`.
After a build, print the codes for the demo accounts with:

```bash
ACCESS_CODE_SECRET=... node scripts/access-code.mjs ta:demo-ta student:demo-student
```

Codes do not expire. Changing the secret revokes all of them. Terminate TLS
in a reverse proxy that forwards to the loopback API, and limit request rate,
concurrent uploads, and body-read time there.

For browser accounts, build the app and run `npm run provision:admin -- <username> "<display name>"`
on the API host against the same SQLite path as the API. Give the one-time
activation code to the intended administrator through an approved channel.
They use **Kích hoạt tài khoản** and set a password, then manage accounts in
**Tài khoản**. Read the [session and account contract](docs/contract/identity.md)
for expiry and revocation behavior.

## Classroom workspaces

- **Quản trị** creates terms and classes, assigns teaching assistants and
  manages accounts. Link an existing PA#3 identity before giving the new
  account its first membership to keep the original scoped history.
- **Trợ giảng** imports a roster, drafts a lab, previews the student view,
  runs a preflight in the C++ sandbox and opens submissions. The review inbox
  supports assignment and versioned decisions. Publish releases the grades,
  then the gradebook supports CSV and the TA can resolve deduction appeals.
- **Sinh viên** opens assigned classes, submits or uploads C++ source, and
  sees the server-side attempt history and the counted submission on any
  browser. Published grades, appeals, calendar and notifications each have
  their own view.
- **Vận hành** shows queue depth, worker health, traces and budget. Set
  `OPS_REPORT_DIR` to an operator-managed report directory, or use
  `tmp/operations`. The [operations runbooks](docs/operations/) describe
  the load, evaluation and recovery report producers.

Run `npm run test:frontend` for React components. For browser tests, install
Chromium with `npm exec -- playwright install chromium` and run
`npm run test:e2e`. The browser tests use a local API instance, temporary
SQLite and synthetic accounts. Set `LEETKOB_E2E_DOCKER=1` to run the student
submission journey with the actual Docker worker. See the [class and authoring contract](docs/contract/classes-and-authoring.md)
and [grading and operations contract](docs/contract/product-workflows.md).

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
worker's Docker client. The demo lab and enrollments are seeded when
`JUDGE_DEMO=1`. The API binds to loopback for the development tokens. Labs,
enrollment, and TA decisions persist in SQLite along with submissions.

The worker claims submissions with a 60-second lease renewed while it runs.
An expired job can be claimed again. Only the worker with the current
claim can commit the result, and a judged submission cannot be overwritten.
For the HTTP interface, see [the submission contract](docs/contract/submissions.md).

Compilation and each test run use separate containers. The worker streams
source and inputs over stdin. The default comparison is byte for byte.
Labs can opt in to ignoring trailing horizontal whitespace per line.
The default CPU budget raises `SIGXCPU` at 1 second and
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
initializer. Code that can hide a banned call yields `unsure`: the address of
a banned function, assembler names and symbol aliases, assembly, dynamic
symbol lookup, and internal variants of a banned library function. A sentence
that lists an exception beside backticked names is also `unsure`. The student
status API exposes the judging verdict. Constraint decisions stay in the
[TA review and grade workflow](docs/contract/pa3-review.md).

Reproduce the hard-rule run using the bundled [official dev set](dev-set/)
at upstream commit `552c811db2d35a23d641bc4fdffc1ac120be1a28`.

```bash
docker build --tag leetkob-sandbox:pa3 sandbox
MODEL_OFF=1 npm run check:constraints -- dev-set /tmp/leetkob-predictions.jsonl /tmp/leetkob-call-log.jsonl
node dev-set/eval.mjs --data dev-set --predictions /tmp/leetkob-predictions.jsonl
```

The checker reads each problem's statement and constraints and the C++ source.
Write predictions and the optional call log outside the dataset directory.
The call log records routing
decisions. Fake-provider tests cover semantic routing, schema failures,
timeouts, evidence validation, and spending.

The model-off run decided **55/55 ban-list pairs**, caught **15/15 hard-rule
violations** with accepted evidence, and had **0 wrongful deductions**. It
made **0 model calls** and returned `unsure` for all 47 semantic pairs. For the
whole set the scorer reports 40.5% recall and 46.1% unsure and exits with code
`1`, as the aggregate thresholds include semantic constraints.

## PA#3 offline checker image

After installing dependencies and pulling the pinned base images, build and
run the checker with the network disabled.

```bash
npm run build
docker build --network none -f checker/Dockerfile -t leetkob-checker:pa3 .
node checker/run.mjs dev-set /tmp/leetkob-predictions.jsonl /tmp/leetkob-call-log.jsonl
node dev-set/eval.mjs --data dev-set --predictions /tmp/leetkob-predictions.jsonl
```

The wrapper streams dataset inputs to a non-root checker container with no
network, host mounts, Docker socket, or model credentials. GCC performs syntax
analysis inside that container. The image always runs with the model off. Five
separate labelled cases live in [eval-cases](eval-cases/).

## PA#3 local demonstration

Build the submission sandbox and application, then run the HTTP demo against
the same public dataset.

```bash
docker build --tag leetkob-sandbox:pa3 sandbox
npm run build
node scripts/demo-pa3.mjs dev-set
```

The script creates the `sort-merge` lab through the TA API, enqueues three
official examples with the worker stopped, starts the worker, and checks the
student and TA views. It also checks the Publish gate and the resulting grades.
It forces `MODEL_OFF=1` and uses a temporary SQLite file.
The lab explicitly ignores trailing spaces on output lines.
See [PA3.md](PA3.md) for local accounts, endpoints, and evidence.

## Model data and cost (PA#3 policy)

The semantic adapter targets OpenAI
[`gpt-5.4-mini-2026-03-17`](https://developers.openai.com/api/docs/models/gpt-5.4-mini).
Only the statement, one constraint with its optional rubric clarification, and
sanitized C++ may be sent. The sanitizer strips comments and masks known
identities, labelled fields, and name-like literals. The adapter validates a structured verdict and evidence
against lines visible to the model. Invalid output, timeout,
or exhausted budget yields `unsure`. The TA decides all deductions.

Before live evaluation, use a dedicated
[project with an enforced hard spending limit](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
of **USD 5.00 per month**. Enable **Enforce a hard limit** in the provider's
project settings. The provider can take time to enforce that limit, and the
local ledger reserves spend before each request. Configure
`MODEL_PROVIDER=openai`, the pinned
`MODEL_NAME`, the server-side `MODEL_API_KEY`, `MODEL_MONTHLY_SPENDING_CAP_USD`
up to `5`, and `MODEL_SPENDING_CAP_USD_PER_LAB` up to `0.50`. The worker and
host checker use the same SQLite ledger when they share `JUDGE_DB_PATH`.
The adapter reserves USD 0.309216 per call for the largest billable request.
One day can reserve at most a fifth of the monthly cap, and at least USD 1,
so new labs cannot spend the month at once. A cap below this reservation keeps semantic verdicts at `unsure`. Verified
usage replaces the reservation after the request. Use `MODEL_OFF=1` for offline
runs.

At USD 0.75 per million uncached input tokens and USD 4.50 per million output
tokens, an example of 2,000 input plus 200 output tokens is USD 0.0024 per
semantic call. Eighty submissions with one semantic constraint would cost
USD 0.192; with two, USD 0.384. These estimates have no live usage data.
For an approved evaluation on the public synthetic dev set, set
`MODEL_AUDIT_PROMPTS=1` to include sanitized prompts in the CLI call log
beside provider request IDs, model, token counts, latency, and estimated cost.
Set `MODEL_AUDIT_REQUIRE_REQUEST_ID=1` with a separate call-log path to
stop a live evaluation if a call lacks a distinct provider ID or usage.
An optional `MODEL_AUDIT_RUN_ID` groups its synthetic lab budgets under a
run name. The daily and monthly budgets still use the configured shared ledger.

Model credentials live only in the deployment secret store. They must never enter Git history, logs, prompts, or the code-judging sandbox.

For [OpenCode Go](https://opencode.ai/docs/console/go/), set
`MODEL_PROVIDER=opencode-go` and `MODEL_OFF=0`. Use
`MODEL_NAME=deepseek-v4.1-flash` for the PA5 demo workers. CI explicitly
selects `MODEL_NAME=glm-5.3-flash`, also the default for existing Go clients. Inject only `OPENCODE_API_KEY` from its secret store.
Disable **Use balance** in Go to block overages. The worker calls the
[Go catalog](https://opencode.ai/inference/go/v1/models) model directly at
`https://opencode.ai/inference/go/openai/v1/chat/completions`, with a
hashed submission session and the LeeTKOB user agent. It ignores the router
endpoint and key. A missing provider request or log ID yields `unsure`.

Use the same spending caps. Each GLM call reserves USD 0.028024 for 180,000
input and 2,048 output tokens. The ledger charges the greater of the balance
debit and token value rounded up to microdollars (USD 0.15 input, 0.03 cached,
0.50 output per million). The private worker event `model.billing` records
the reported balance debit and subscription allowance separately when supplied.
A zero debit can still consume the subscription quota.

DeepSeek V4.1 Flash uses USD 0.15 input, 0.003 cached and 0.60 output per
million tokens. Each call reserves USD 0.056458 including the catalog's
2x peak multiplier. Settlement covers the reported list cost, allowance
and balance charge with a floor at token value. A missing list cost uses
the peak estimate. Enable Global regions in the Go workspace if the
provider restricts this model. Only authorized, sanitized inputs may be sent.

For the local 9Router route, set `MODEL_PROVIDER=9router` and
`MODEL_NAME=cx/gpt-6.1-sol`. The worker sends requests to loopback port
20128 and uses the 9Router API key supplied as `MODEL_API_KEY`. Verify that
the router lists this model and configure its upstream account's spending
limit before using it. Use the direct model route with upstream fallback
disabled. The same daily, monthly and per-lab caps apply. A routed call
reserves for the serialized request size plus 20,000 tokens of framing,
with a maximum of USD 0.470480. The reservation uses USD 2.50 per million
input tokens and USD 10 per million output tokens. The provider's reported
usage determines the final local estimate.

The gateway must preserve the original provider's request ID when it
converts upstream events to JSON. LeeTKOB can read `x-request-id` and,
on the 9Router route, `x-oai-request-id`. The strict audit uses these
headers to verify evidence. For 9Router 0.5.119, apply the
[header forwarding patch](docs/evidence/9router-0.5.119-request-id.patch)
to upstream commit `d1970ac91561a8f4224cbfef7921dc8ee7dc7c5c` when rebuilding
the gateway.

The [real-model run](docs/evidence/pa3-live-9router/) used GPT-6.1 Sol and
recorded 47 calls with upstream request IDs, 33,098 input tokens, and 870
output tokens. Summing the per-call estimates gives USD 0.091456. At the
observed mean, an 80-submission lab is estimated at
`80 × 0.091456 ÷ 47 = USD 0.155670` for one semantic constraint per
submission and `160 × 0.091456 ÷ 47 = USD 0.311340` for two.

## Branch gate

`main` must require the GitHub Actions check named `quality-gate`, require a pull request and one approval, dismiss stale approvals, require conversation resolution, block force pushes/deletion, and apply the rule to administrators. Evidence links belong in `PA2.md`.

## Product sources

- `LeeTKOB — class project brief.pdf` in this repository.
- [LeeTKOB product-owner FAQ](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md), especially FAQ-01 and FAQ-12.

## PA#4 evaluation and marking

Run the offline guardrail and API tests with `npm run check`. To include
the real Docker sandbox tests, first build `leetkob-sandbox:pa3`, then run
`JUDGE_SANDBOX_TEST=1 npm test`. The tests use fake model responses.

The `constraint-eval` job checks fresh predictions from both `dev-set` and
`pa4-cases` using the published `dev-set/eval.mjs`. CI uses
`MODEL_PROVIDER=opencode-go` and `MODEL_NAME=glm-5.3-flash`. Only the
evaluation step receives the Actions secret `OPENCODE_API_KEY`. The
older PA4 router settings remain separate. To reproduce the evaluation
on a trusted host with the sandbox image available, inject the Go secret,
export the same provider and model, then run `npm run build` and
`bash scripts/eval-pa4.sh tmp/pa4-eval 3`.

To build and run the marking checker on a Linux Docker host:

```bash
npm run build
docker build --network none -f checker/Dockerfile -t leetkob-checker:pa3 .
docker build --network none -f checker/marking.Dockerfile -t leetkob-marking:pa4 .
node checker/mark.mjs "$DATASET_DIR" "$PREDICTIONS_PATH"
```

Point `DATASET_DIR` to the published-format dataset and set
`PREDICTIONS_PATH` to a path outside it. The launcher starts two sibling
containers. The compiler container runs offline with no model credentials.
The model container makes semantic checks without GCC or the Docker socket.
The launcher itself needs Docker access. If the marking harness runs the
launcher inside a container, it needs a way to start the two sibling containers.

The model host for marking is `leetkob.18-143-117-147.sslip.io:443`.
Use the Docker network that the marking harness allows to reach that host
by setting `PA4_MODEL_NETWORK` when needed. The launcher passes standard
HTTP(S) proxy settings to the model container only. Inject these values from
`marking.env`, attached separately to the submission:

```dotenv
MODEL_PROVIDER=9router
MODEL_NAME=cx/gpt-6.1-sol
MODEL_9ROUTER_ENDPOINT=https://leetkob.18-143-117-147.sslip.io/pa4-model/v1/chat/completions
MODEL_SPENDING_CAP_USD_PER_LAB=0.50
MODEL_MONTHLY_SPENDING_CAP_USD=5
```

Add `MODEL_API_KEY` to the separate marking environment using a dedicated
9Router key. The endpoint requires a bearer key and accepts only the model
call. The dashboard stays on EC2 loopback. Use `MODEL_OFF=1` for an entirely
offline smoke test. See [PA4.md](PA4.md) for the evidence and release status.
