# PA#3 lab setup, review and published grades

The local API uses synthetic bearer tokens. All failures use RFC 9457
`application/problem+json`. Unknown and out-of-scope resources share a
`404` response. The [Publish contract](publish-lab.md) and
[submission status contract](submissions.md) define their own responses.

## Labs

`POST /classes/{classId}/labs` requires a TA assigned to the class. Supply
one JSON object with `title`, `statement`, a future UTC `deadline`, one to
24 `tests` with strings `input` and `expectedOutput` of up to 64 KiB each,
and up to 12
`constraints`. Each constraint has a distinct `id`, `text`, and numeric
`deduction` from 0 to 10. Optional `outputComparison` defaults to
`exact`. Use `ignore-trailing-whitespace` to ignore spaces and tabs at line
ends while preserving line breaks and internal whitespace. The policy is
snapshotted with the tests. The optional [classification fields](classes-and-authoring.md#classification-and-drafts)
`difficulty` and `topics` are independent of judging. The JSON request body limit is 20 MiB. The API
returns `201` with `id`, `title`, and
`deadline`. Its `Location` points to the lab. Invalid definitions return
`400`; a class outside the TA's assignments returns `404`. The caller's
role and class are checked before the body is read, so `401`, `403` and
`404` take precedence over a malformed body. A class holds at most 200 labs,
and further labs return `429` with type `lab-limit`.

`GET /labs/{labId}` is available to a TA assigned to the class and students
enrolled in it. The projection contains `id`, `title`, `statement`,
`deadline`, `constraints`, and `publishedAt`, plus `difficulty` and `topics` when set. The judge tests stay private.

## TA review

- `GET /labs/{labId}/reviews` returns `{ items }` for current counted
  attempts. Each item contains the submission ID, snapshotted constraint and
  deduction, proposed verdict, evidence, whether review is required, and any
  recorded human review. An `unsure` item can include a diagnostic reason.
- `GET /labs/{labId}/reviews/{submissionId}` returns the source and items
  for one judged attempt, including an earlier attempt. A student cannot
  read either review endpoint.
- `PUT /labs/{labId}/reviews/{submissionId}/{constraintId}` saves a TA
  decision. Send `{ "decision": "confirm", "reason": "...", "lines": [12] }`
  to record a violation. Evidence lines must reference real nonblank lines;
  a TA may accept existing valid violation evidence by omitting `lines`.
  Send `{ "decision": "dismiss", "reason": "..." }` to record a pass. The
  API returns the updated item and records changes in the review audit.
  Invalid decisions return `400`. A published lab rejects further review
  changes with `409`.

Each student's latest attempt is counted regardless of judge verdict. The
gate waits for latest attempts to finish and for a human decision on every
violation, every unsure, and the persistent random sample of 10% of passes
rounded up. A resubmission keeps the student's place in that sample. Once a
TA confirms a violation, the student's later attempts need a decision on
that constraint. An earlier attempt stays available to the TA and does not affect
the gate or score.

See [FAQ-01 for class access](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-01-ai-t%E1%BA%A1o-l%E1%BB%9Bp-ai-t%E1%BA%A1o-lab-sinh-vi%C3%AAn-v%C3%A0o-l%E1%BB%9Bp-th%E1%BA%BF-n%C3%A0o)
and [FAQ-08 through FAQ-12 for visibility, review, and grades](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08-sinh-vi%C3%AAn-th%E1%BA%A5y-k%E1%BA%BFt-qu%E1%BA%A3-so%C3%A1t-l%C3%BAc-n%C3%A0o).

## Student grade

`GET /submissions/{submissionId}/grade` returns the owning student's
`submissionId`, `score`, and confirmed `deductions` after Publish. A
deduction includes the constraint, description, amount, verified source
lines, and the TA's reason. An Accepted attempt starts at 10 and subtracts
confirmed deductions with a floor of zero. A non-Accepted attempt scores
zero. Other students, superseded attempts, and unpublished grades receive
`404`. Before Publish, [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08-sinh-vi%C3%AAn-th%E1%BA%A5y-k%E1%BA%BFt-qu%E1%BA%A3-so%C3%A1t-l%C3%BAc-n%C3%A0o)
limits the student's submission view to judge status and test verdicts.
