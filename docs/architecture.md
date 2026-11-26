# LeeTKOB architecture

The repository contains a React browser app, a NestJS HTTP API, and a separate Node.js judging worker. The API and worker run on the same host and share one SQLite database.

```mermaid
flowchart LR
    Browser["Browser · React"]
    API["Backend API · NestJS"]
    Labs["Labs and class membership<br/>in memory"]
    Queue[("SQLite<br/>submissions and verdicts")]
    Worker["Judge worker · Node.js"]
    Container["Sandbox · Docker and GCC"]

    Browser -->|"Submit source and poll verdict"| API
    API -->|"Check roles and lab ownership"| Labs
    API -->|"Enqueue and read status"| Queue
    Worker -->|"Claim, renew and save verdicts"| Queue
    Worker -->|"Stream source or input"| Container
    Container -->|"Bounded output and exit state"| Worker
```

## Backend layers

The API uses NestJS with Express. The judging worker is a separate Node.js
process. Both entry points compose the same application and infrastructure
without sharing a server process.

```mermaid
flowchart TB
    Bootstrap["Composition roots · bootstrap/"]
    Presentation["Presentation · NestJS controllers and HTTP errors"]
    Application["Application · publish, submit, read and judge use cases"]
    Domain["Domain · labs, submissions and verdict policies"]
    Infrastructure["Infrastructure · in-memory labs, SQLite queue and Docker"]

    Bootstrap --> Presentation
    Bootstrap --> Application
    Bootstrap --> Infrastructure
    Presentation --> Application
    Application --> Domain
    Infrastructure -.->|Implements application ports| Application
    Infrastructure --> Domain
```

| Layer          | Location                      | Responsibility                                            |
| -------------- | ----------------------------- | --------------------------------------------------------- |
| Presentation   | `backend/src/presentation/`   | Adapt HTTP and CLI inputs and render transport responses. |
| Application    | `backend/src/application/`    | Run use cases and declare ports for their dependencies.   |
| Domain         | `backend/src/domain/`         | Define domain models and policies.                        |
| Infrastructure | `backend/src/infrastructure/` | Implement ports for persistence and sandbox execution.    |
| Composition    | `backend/src/bootstrap/`      | Wire implementations and start the API, worker, or CLI.   |

### File names

Use the layer directory for the dependency boundary and the filename suffix
for the role. Name the subject first in kebab-case.

| Role                                  | Example relative to `backend/src/`                                                                                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model and policy                      | `domain/labs/lab.model.ts`, `domain/labs/lab-lifecycle.policy.ts`                                                                                                                                                                  |
| Use case and workflow service         | `application/labs/publish-lab.use-case.ts`, `application/submissions/submission-workflow.service.ts`                                                                                                                               |
| Port                                  | `application/judging/judge-queue.port.ts`                                                                                                                                                                                          |
| Adapter and repository                | `infrastructure/sandbox/docker-cpp-sandbox.adapter.ts`, `infrastructure/persistence/in-memory-lab.repository.ts`                                                                                                                   |
| Controller, parser, mapper and filter | `presentation/http/controllers/submission.controller.ts`, `presentation/http/development-bearer-token.parser.ts`, `presentation/http/problems/application-error.mapper.ts`, `presentation/http/problems/problem-details.filter.ts` |
| CLI command                           | `presentation/cli/constraint-dataset.command.ts`                                                                                                                                                                                   |
| Entrypoint and factory                | `bootstrap/http-api.bootstrap.ts`, `bootstrap/http-api.factory.ts`                                                                                                                                                                 |

The bootstrap layer contains process entry points. The API factory wires the
Nest module, and the dataset bootstrap supplies the checker to the CLI
command. Application use cases import the domain and their ports.
Presentation and Infrastructure can import inward. ESLint prevents the
other layers from importing bootstrap files and requires static relative
imports in Domain and Application.

The lab repository applies publication rules and writes the first publication
inside one synchronous operation. The SQLite queue uses an atomic claim and
checks the lease token when completing a submission. These boundaries preserve
the first publication audit and the single stored judging result across
retries.

The [submission contract](contract/submissions.md) and
[Publish contract](contract/publish-lab.md) define the public HTTP behavior.
The React frontend is in `frontend/src/`, the container image is in
`sandbox/`, and `test/` holds the HTTP contract, queue recovery and Docker
integration tests.

## Submission flow

1. React sends source and an idempotency key to `POST /labs/{labId}/submissions`. The API validates enrollment and deadline, saves the source and an immutable snapshot of the judge tests and constraints, and returns a queued receipt.
2. An independent worker claims the row with a lease. It compiles in one Docker container and streams the executable to a fresh container for each test.
3. After `AC`, the worker uses a separate sandbox analysis operation to collect C++ syntax facts and evaluates the snapshotted ban lists. It commits the private decisions with the judging result under the same lease. If the worker dies, another worker can reclaim the expired job. SQLite rejects late writes from stale workers.
4. React polls `GET /submissions/{submissionId}` until the result is judged. The response exposes verdicts and keeps the judge's inputs, expected outputs and diagnostics on the server.

## Runtime

In development Vite proxies the HTTP calls to Nest. In a local production build Nest serves the compiled React assets and the API from the same origin. The worker is started separately in both modes.

The demo uses loopback-only development credentials and in-memory lab and enrollment records. Submission rows persist across API and worker restarts. SQLite requires a shared local file, so multiple API or worker hosts would require a shared database before deployment can scale across hosts.
