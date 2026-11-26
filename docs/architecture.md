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
    Bootstrap["Composition roots · app.ts, server.ts, worker.ts"]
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

| Layer          | Location                                       | Responsibility                                                                                                                                                                                      |
| -------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Presentation   | `backend/src/presentation/http/`               | Parse Express requests and development bearer tokens, call the use cases, and produce response bodies, headers and RFC 9457 Problem Details.                                                        |
| Application    | `backend/src/application/`                     | Authorize class access, coordinate the Publish and submissions workflows, and manage a judging attempt. `ports.ts` declares the repository, queue and judge interfaces required by these workflows. |
| Domain         | `backend/src/domain/`                          | Define labs, users, submission statuses and verdicts. Own the deadline and publication rules, source size and verdict aggregation.                                                                  |
| Infrastructure | `backend/src/infrastructure/`                  | Store labs and class membership in memory, persist submission snapshots and leases in SQLite, and execute isolated C++ compilation and tests through Docker.                                        |
| Composition    | `backend/src/app.ts`, `server.ts`, `worker.ts` | Supply the adapters to the use cases and start the API or worker.                                                                                                                                   |

Imports point toward the core. Domain code imports only domain code.
Application code depends on the domain and its own ports. Presentation and
Infrastructure can import inward, and the composition roots connect the
concrete implementations. ESLint checks static layer imports and requires
static relative imports inside Domain and Application. CI runs the same lint
check as local development.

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
