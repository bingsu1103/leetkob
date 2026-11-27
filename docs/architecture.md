# LeeTKOB architecture

The repository contains a React browser app, a NestJS HTTP API, and a separate Node.js judging worker. The API and worker run on the same host and share one SQLite database.

```mermaid
flowchart LR
    Browser["Browser · React"]
    API["Backend API · NestJS"]
    Queue[("SQLite<br/>labs, submissions, verdicts and reviews")]
    Worker["Judge worker · Node.js"]
    Container["Sandbox · Docker and GCC"]
    Model["Optional semantic model"]

    Browser -->|"Submit source and poll verdict"| API
    API -->|"Authorize and store labs, submissions and reviews"| Queue
    Worker -->|"Claim, renew and save verdicts"| Queue
    Worker -->|"Stream source or input"| Container
    Container -->|"Bounded output and exit state"| Worker
    Worker -->|"Sanitized semantic input, within budget"| Model
```

## Backend features

Open the feature directory to find its HTTP or CLI entrypoints, use cases,
business rules and adapters. The API runs on NestJS with Express. The worker and
the dataset CLI have separate entrypoints in `backend/src/bootstrap/`.

| Feature     | Directory                  | Responsibility                                                                  |
| ----------- | -------------------------- | ------------------------------------------------------------------------------- |
| Labs        | `backend/src/labs/`        | Lab records, class membership and publication.                                  |
| Submissions | `backend/src/submissions/` | Submit and read solutions, persist jobs and verdicts.                           |
| Judging     | `backend/src/judging/`     | Claim submissions, manage leases, run tests through Docker and record verdicts. |
| Constraints | `backend/src/constraints/` | Evaluate lab constraints and run the dataset CLI.                               |
| Reviews     | `backend/src/reviews/`     | Scope TA access, persist decisions, and provide Publish readiness.              |
| Shared      | `backend/src/shared/`      | Authenticated identity, application errors and common HTTP handling.            |

`labs/labs.module.ts` and `submissions/submissions.module.ts` register each
feature's HTTP controller and use case providers. `LabsModule` exports the
`LAB_REPOSITORY` provider. `SubmissionsModule` imports the same configured
module so both features see the same lab records and publication state. The
HTTP bootstrap composes the modules and configures the server.

### Layers inside a feature

| Directory         | Responsibility                                             | Example                                           |
| ----------------- | ---------------------------------------------------------- | ------------------------------------------------- |
| `presentation/`   | Adapt HTTP or CLI inputs and render responses.             | `labs/presentation/lab-publication.controller.ts` |
| `application/`    | Run use cases and declare dependency ports.                | `labs/application/publish-lab.use-case.ts`        |
| `domain/`         | Define framework-independent models and business policies. | `labs/domain/lab-lifecycle.policy.ts`             |
| `infrastructure/` | Implement ports for persistence and sandbox execution.     | `labs/infrastructure/in-memory-lab.repository.ts` |

Each feature uses the directories it needs. File names identify the subject in
kebab-case and end with the role, such as `.use-case.ts`, `.port.ts`, or
`.adapter.ts`. The Publish request starts in the lab controller, calls the
publication use case, and reaches storage through the `LabRepository` port.

Presentation and infrastructure can import application and domain code.
Application can import domain code. These rules apply across features.
ESLint keeps the core's imports static and relative, and blocks static imports of
bootstrap files and Nest module wiring from the four layers.

The submissions feature owns the SQLite adapter, which implements the
submission repository port for the API and the judge queue port for the
worker. The Docker adapter belongs to judging. The worker and dataset CLI
compose the constraint checker with the sandbox analyzer at their entrypoints.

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
3. After `AC`, the worker extracts C++ facts in the sandbox and evaluates
   the snapshotted ban lists. Only semantic constraints use the optional
   provider. The worker stores verdicts and private review items together
   under the current lease. SQLite rejects writes from stale workers.
4. React polls `GET /submissions/{submissionId}` until the result is judged.
   The TA reviews proposals through the class-scoped API. Publish checks
   latest attempts and unresolved required reviews before making confirmed
   grades visible. The [TA and grade contract](contract/pa3-review.md) defines
   those projections.

## Runtime

In development Vite proxies the HTTP calls to Nest. In a local production build Nest serves the compiled React assets and the API from the same origin. The worker is started separately in both modes.

The demo uses loopback-only development credentials. Its lab definitions,
enrollments, submissions, and reviews persist across restarts. The PA#2
contract harness still uses an in-memory lab adapter. Run one API process
and a separate worker against the same local SQLite file.
