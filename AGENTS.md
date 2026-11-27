# LeeTKOB engineering and assistant rules

## Stack and reference documents

- Use Node.js 22 (22.12+), npm, strict TypeScript, NestJS with Express, React with Vite, Vitest, ESLint, and Prettier.
- The NestJS API and the Node.js judging worker run as separate processes on the same host. They share one local SQLite database for labs, membership, submissions, verdicts, and reviews. The PA#2 contract harness uses in-memory lab records. Docker and GCC compile, run, and analyze C++17.
- See [architecture and runtime](docs/architecture.md), [HTTP contracts](docs/contract/), [setup and model limits](README.md), and [development permissions and secret handling](SECURITY.md).

## Backend architecture

Group code under `backend/src/` by feature. Create layer directories where the feature has code for that responsibility.

| Directory      | Responsibility                                                                            |
| -------------- | ----------------------------------------------------------------------------------------- |
| `labs/`        | Lab records, class membership, and publication.                                           |
| `submissions/` | Submission workflow and the SQLite adapter shared by the API and worker.                  |
| `judging/`     | Queue claims, lease handling, judge verdicts, and the Docker adapter.                     |
| `constraints/` | Constraint evaluation, evidence, and the dataset CLI command.                             |
| `reviews/`     | TA authorization, human review decisions, and Publish readiness.                          |
| `shared/`      | Authenticated identity, application errors, and reusable HTTP handling.                   |
| `bootstrap/`   | Process entrypoints, runtime configuration, and composition for the API, worker, and CLI. |

| Layer within a feature | Responsibility                                                                                     | Allowed layer imports               |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `presentation/`        | Adapt HTTP or CLI input, invoke a use case, and map the result to a response.                      | Presentation, Application, Domain   |
| `application/`         | Orchestrate use cases, enforce workflow authorization, and define ports for required dependencies. | Application, Domain                 |
| `domain/`              | Define business models, invariants, and policies.                                                  | Domain only                         |
| `infrastructure/`      | Implement ports using persistence, Docker, or other external dependencies.                         | Infrastructure, Application, Domain |

- Apply the same import direction across features. Use static relative imports in domain and application code. Keep Nest, Express, Node infrastructure, and adapter implementations at the boundary. Layer files must not import bootstrap code or Nest module wiring.
- Register each feature's Nest controllers and providers in its `*.module.ts`. Keep providers private unless another module needs them. `SubmissionsModule` imports the configured `LabsModule` and uses the same lab repository instance as Publish.
- Provide concrete adapters at the composition boundary. Keep use cases callable through their ports in tests. The worker and CLI wire dependencies at their own entrypoints.
- Keep code owned by its feature. Place code in `shared/` when it serves multiple features and has no single feature owner.
- Name files by subject and role in kebab-case. Use suffixes such as `.controller.ts`, `.use-case.ts`, `.service.ts`, `.port.ts`, `.model.ts`, `.policy.ts`, `.repository.ts`, `.adapter.ts`, and `.module.ts`. For example, `labs/application/publish-lab.use-case.ts` and `judging/application/judge-queue.port.ts`.

## Frontend architecture

- Put UI and interaction state in React components under `frontend/src/`. Keep HTTP requests, response parsing, and public API types in the client boundary, currently `frontend/src/api.ts`.
- Use relative API URLs. Vite proxies them in development, and Nest serves the built UI and API from the same origin. Treat server responses as authoritative for access, deadlines, and verdicts.
- Model loading, pending, success, and error states explicitly. Bound API requests with timeouts and clean up polling timers and requests when their scope ends. Keep the idempotency key for retries of the same submission payload.
- Use semantic controls, associated labels, and visible status feedback. Treat values shipped in the client bundle as public.

## Code conventions

- Reuse existing behavior, ports, and error handling before introducing abstractions. Give each file and function a clear responsibility. Extract helpers where they remove duplication or make a rule easier to follow.
- Use descriptive names and keep branching readable. Keep changes focused on the requested behavior. Write comments for invariants or decisions that the code cannot explain on its own.
- Preserve strict typing. Use `unknown` and narrow untrusted values at boundaries. Use type-only imports for types and `.js` specifiers for relative backend ESM imports. Await promises or handle them explicitly. Keep lint, formatting, and type checks enabled.
- Preserve existing callers, persisted data, and public contracts when refactoring. Handle partial failure, retries, and concurrent requests in operations that write state.

## HTTP and judging invariants

- Keep implementation, [HTTP contracts](docs/contract/), and contract tests synchronized. Validate input at its boundary and enforce role and ownership on the server before revealing resource state. Use the same `404` for missing and out-of-scope resources.
- Return RFC 9457 Problem Details for every HTTP error, including parser errors and unknown routes. Keep status codes, problem types, and response fields consistent. Keep internal errors, judge inputs, expected outputs, compiler diagnostics, and private review data out of student responses.
- Publish is irreversible and naturally idempotent. Check deadline and review preconditions on the first Publish. Save its audit fields atomically and return the same author and timestamp on retries and concurrent calls.
- Scope submission keys to the student and lab. Replay the original receipt for the same source, including after the deadline. Return `409` for a changed payload under the same key. Snapshot judge tests and constraints when enqueueing.
- Keep judging asynchronous. Claim and renew jobs with a lease, permit reclaim after expiration, and commit verdicts and constraint decisions under the current claim token. Preserve a committed result on retry. Treat an infrastructure failure as retryable rather than as a student verdict.
- In the worker, check constraints after `AC`. Use resolved C++ syntax facts and exact source evidence for ban lists. Route only semantic constraints to any model integration. With `MODEL_OFF=1`, hard rules still run and semantic constraints return `unsure`. Keep constraint decisions private for TA review.
- Validate model output and evidence under a deadline. Reserve spend before a provider call. Publish grades only from TA-confirmed deductions, and apply them only to the student's latest judged attempt.

## Verification and workflow

- Run `npm run lint`, `npm run format:check`, `npm run typecheck`, and `npm test`. `npm run check` runs those four commands locally. CI runs the same commands individually.
- Run `npm run build` for changes to wiring, entrypoints, or the frontend. For worker or sandbox changes, build the image with `docker build --tag leetkob-sandbox:pa3 sandbox` and run `JUDGE_SANDBOX_TEST=1 npm test`. Report which checks ran and their results.
- Test domain and application behavior offline with deterministic inputs. Exercise HTTP contracts through the running API. Cover changed behavior and regressions, including retries and ownership boundaries when relevant. Use fake providers for model paths.
- Work on a feature branch. When committing, split changes into verifiable units by concern. Record material assistant use, the change or rejected suggestion, and the check that caught mistakes in [AI-LOG.md](AI-LOG.md).
- Follow [SECURITY.md](SECURITY.md). Ask before installing or upgrading dependencies, contacting a paid model, sending repo content externally, pushing or deploying, changing GitHub state, or changing reviewed contracts, fixtures, eval data, or dependency policy.

## Never

- Never read, print, commit, or send `.env`, credentials, private student data, or classmates' work. Use synthetic fixtures and keep real student identities and source out of Git. Keep PA#3 model credentials in the deployment or CI secret store and outside the sandbox. Follow the [model data and cost policy](README.md#model-data-and-cost-pa3-policy) before real calls.
- Never execute untrusted C++ on the host. Keep compilation, execution, and syntax analysis inside the restricted sandbox. Use separate containers for compilation and each test run. Preserve CPU, wall-clock, RAM and swap, process, and output limits. Run non-root with no network, secrets, host mounts, Docker socket, or privileged mode. Keep environment files and API keys outside the sandbox.
- Never make real model calls in unit or contract tests. Never claim a real-model run without provider request IDs.
- Never change the published dev set, `eval.mjs`, or labels. Never tune prompts or hard rules to dev-set submission IDs or code. Never weaken, delete, skip, or rewrite a test or eval case merely to make a check pass.
- Never count a RAM probe that fails to read back its allocation.
