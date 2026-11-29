# Contract for C++ submissions

`POST /labs/{labId}/submissions` accepts a C++17 submission for judging.
`GET /submissions/{submissionId}` returns its status and result. The
[product-owner FAQ](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md)
defines visibility, the submission deadline and the sandbox defaults in FAQ-01–05 and FAQ-08.

## Submit

Send `Content-Type: application/json` with a body containing one field, `source`.
It must be a nonblank string of at most 64 KiB in UTF-8. The
`Idempotency-Key` header must contain 1–128 characters from `A–Z`, `a–z`,
`0–9`, `.`, `_`, or `-`. Authenticate as a student enrolled in the lab's
class. The PA#3 local demo uses `Authorization: Bearer student:<id>`.

Before the lab deadline, each new valid key creates one queue row and
snapshots that lab's judge tests. A published lab is closed to new
submissions. A request received before the deadline remains eligible to
be judged after the deadline.

A student may have five attempts waiting per lab, 50 waiting across labs,
and 50 attempts per lab in total. At most 1,000 attempts may wait across the service. A new key
beyond a limit returns `429` and creates no row. A replay of a known key
is never limited. The worker takes turns and serves the student and lab
that have waited longest since their last turn.

An accepted request and a replay with the same source both return
`202 Accepted` and the original receipt, including after the deadline.
Keys are scoped to a student and lab. Reusing a key with changed source
returns `409`. The `Location` header points to the current submission
status, including when a replay returns the initial receipt.

```json
{
  "id": "36b34d53-80b5-4b62-9b93-ad82be939fb3",
  "status": "queued"
}
```

## Read status

Only the submitting student can read the result, and they must be a
member of the lab's class. An unknown ID, a classmate's ID and an ID from
another class all return `404`.

The `200 OK` response contains `id` and `status` (`queued`, `running` or
`judged`). A `judged` response also includes `result`:

```json
{
  "id": "36b34d53-80b5-4b62-9b93-ad82be939fb3",
  "status": "judged",
  "result": {
    "verdict": "WA",
    "tests": [{ "verdict": "AC" }, { "verdict": "WA" }]
  }
}
```

The overall verdict is the first unsuccessful verdict in test order, or
`AC` if all tests passed. Test verdicts are `AC`, `WA`, `TLE`, `MLE` and
`RE`. A compile error returns overall `CE` with an empty test array.
A retried infrastructure failure remains pending until the worker can
run the job. The response contains verdicts only, keeping test data,
program output, compiler diagnostics and review data private.

## Errors

Errors use RFC 9457 Problem Details and `application/problem+json`.
The `type` prefix is `https://leetkob.example/problems/`. The `instance`
identifies the request path.

| Suffix                    | Status      | Condition                                             |
| ------------------------- | ----------- | ----------------------------------------------------- |
| `authentication-required` | 401         | The bearer token is missing or invalid.               |
| `student-role-required`   | 403         | The caller is outside the student role.               |
| `lab-not-found`           | 404         | The lab is absent or outside the student's classes.   |
| `submission-not-found`    | 404         | The submission is absent or outside visibility.       |
| `invalid-submission`      | 400         | The source, body shape or idempotency key is invalid. |
| `submission-limit`        | 429         | A waiting or total attempt limit is reached.          |
| `submissions-closed`      | 409         | The deadline has passed or the lab is published.      |
| `judging-unavailable`     | 409         | The lab has no judge tests.                           |
| `idempotency-conflict`    | 409         | The key belongs to a different source.                |
| `invalid-http-request`    | 400/413/415 | HTTP request parsing, body limit or media type error. |
| `internal-error`          | 500         | The request failed unexpectedly.                      |
