# PA#4 · Evaluation and human review

## CI evidence

- [PA#4 pull request](https://github.com/bingsu1103/leetkob/pull/7)
- [Required checks on main](https://github.com/bingsu1103/leetkob/settings/branches)
  include `quality-gate` and `constraint-eval`. Main requires approval and
  CODEOWNERS review where applicable.
- [Green provider-backed CI run](https://github.com/bingsu1103/leetkob/actions/runs/46691909992)
  caught 37/37 published violations and 6/6 independent violations, with
  0 wrongful deductions and 0 unsure pairs. The job made 57 provider calls,
  at a metered estimate of USD 0.101351.
- [Controlled regression PR #8](https://github.com/bingsu1103/leetkob/pull/8)
  removed semantic violation verdicts after calling the model. The
  [red CI run](https://github.com/bingsu1103/leetkob/actions/runs/46692143660)
  scored 15/37 published violations (40.5% recall), causing the required
  `constraint-eval` check to fail while `quality-gate` passed. GitHub
  reported the merge blocked. The [fixing commit](https://github.com/bingsu1103/leetkob/commit/e1c94c5a721d9926d5f0d846a2c35d605dbc2912)
  restored the checker, leaving the evaluator, cases and labels intact.
- [CI for the `pa4` tag](https://github.com/bingsu1103/leetkob/actions?query=branch%3Apa4)
  runs three live repetitions on the tagged revision and publishes metrics,
  verdict-change counts and metered cost in the job artifact.
- Ten independent cases entered history in `d1bb6ee`. They cover four trap
  passes, three comment-injection violations, and three disguised violations.
- The published dev-set Git tree and both rubric SHA-256 hashes are checked
  before the checker runs. Fork PRs fail the live check without secrets. After
  review, a maintainer can mirror the revision to a trusted internal branch
  and replace the fork PR with an internal PR.

### Three runs of the same revision

The first three provider-backed runs used commit
[`cd39dd9`](https://github.com/bingsu1103/leetkob/commit/cd39dd99f078818a6b78113f8b76974d6f05e792),
9Router on EC2, and the `cx/gpt-6.1-sol` route. Each run recorded usage and
distinct provider request IDs for 47 published-set semantic calls and 10
independent-case calls. The unchanged evaluator returned 0 for both datasets
in all three runs. [Aggregate evidence](docs/evidence/pa4-ec2-9router/summary.json)

| Dataset                | Wrongful per run | Recall min–max    | Unsure min–max | Pairs with a changed verdict |
| ---------------------- | ---------------: | ----------------- | -------------- | ---------------------------: |
| Published dev set      |                0 | 100%–100% (37/37) | 0%–0% (0/102)  |                            0 |
| Independent PA#4 cases |                0 | 100%–100% (6/6)   | 0%–0% (0/10)   |                            0 |

The estimated provider cost for one two-dataset gate run, using metered
usage at the configured route rates, was USD 0.101091, 0.101021 and 0.100821
across these runs. The mean was USD 0.100978. The independent cases later
received terminal newlines to match the functional judge. Their labels and
constraint evidence lines are unchanged.

## Marking run

The entrypoint and build commands are in the [README](README.md#pa4-evaluation-and-marking).
The model host is `leetkob.18-143-117-147.sslip.io:443`. Marking uses the
HTTPS chat-completion route with a dedicated bearer key. This command
was tested with `MODEL_OFF=1` on the published set and the ten independent
cases. All 112 pairs received a prediction.

| Dataset                | Wrongful |        Recall |         Unsure | Scorer exit |
| ---------------------- | -------: | ------------: | -------------: | ----------: |
| Published dev set      |        0 | 15/37 (40.5%) | 47/102 (46.1%) |           1 |
| Independent PA#4 cases |        0 |      0/6 (0%) |   10/10 (100%) |           1 |

The [PA#3 9Router run](docs/evidence/pa3-live-9router/eval.txt) reported
0 wrongful deductions, 37/37 recall and 0/102 unsure on the same published
dev set. That result precedes the PA#4 schema change and uses a different
provider route. The three PA#4 EC2 runs provide a current dev-set estimate. Course staff
run the held-out set separately.

## Deployment

The first deployment at the [LeeTKOB HTTPS site](https://leetkob.18-143-117-147.sslip.io/)
used the staged PA#4 revision `48004b4`. API and worker were restarted into that
checkout after verifying that they shared the same external SQLite
database. Public HTTPS returned 200 after restart. The marking endpoint
returned 401 for missing or invalid keys, 405 for GET and 404 for a sibling
dashboard path. The GitHub Actions run exercised an authorized model call
through the same endpoint.

## Guardrails

Each row links a dedicated change in Git history. The schema, evidence,
timeout and deduction regression assertions failed before their fixes.
The spend cap already reserved cost before model calls. Its follow-up
test verifies that a denied call appears as required, private TA review.

| Guardrail  | Follow-up commit                                                  | Protected case                                                                                   |
| ---------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Schema     | [`620c6ba`](https://github.com/bingsu1103/leetkob/commit/620c6ba) | Reject duplicate keys, including escaped aliases of required fields.                             |
| Evidence   | [`f180949`](https://github.com/bingsu1103/leetkob/commit/f180949) | Exclude a continued comment line and preserve the exact subsequent CRLF code line.               |
| Timeout    | [`489d115`](https://github.com/bingsu1103/leetkob/commit/489d115) | Reach the deadline even when the response body ignores the abort signal.                         |
| Cost cap   | [`45cb103`](https://github.com/bingsu1103/leetkob/commit/45cb103) | Skip the call when its reservation cannot fit and show the reason in the private TA queue.       |
| Deductions | [`688e666`](https://github.com/bingsu1103/leetkob/commit/688e666) | Keep provider-supplied deductions, constraint IDs and decision origins out of recorded verdicts. |

| Rule       | Test evidence                                                                                                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema     | [Model adapter tests](test/model-constraints.test.ts) cover invalid JSON, prose, fences on both routes, unknown verdicts, missing fields, and extra or duplicate constraint records.                                                     |
| Evidence   | The same tests check original line numbers through comment and identity sanitization, reject text-bearing model evidence, and reject removed, duplicate or out-of-range lines. The adapter takes evidence text from the original source. |
| Timeout    | The model tests use fake providers for an aborted request and a response whose validation crosses the deadline.                                                                                                                          |
| Cost cap   | The SQLite test checks overlapping reservations, persistence across connections, and the per-lab and monthly limits. The private review UI displays the exhaustion reason.                                                               |
| Deductions | A fake response with a deduction is rejected. The [Publish contract test](test/review-contract.test.ts) checks that the student receives the configured two-point deduction after TA confirmation and Publish.                           |

[Checker tests](test/judging-constraints.test.ts) cover ban-list decisions with
the model disabled and the separation between hard rules and semantic calls.

## Where we stop it

**Who pays when the checker is wrong?** A false violation can cost a student
points if the TA confirms it incorrectly. The TA spends time reviewing
violations, uncertainty and sampled passes. A false pass can leave a rubric
violation uncorrected and cost the class consistent grading.

**How do we know?** On the published 102-pair set, the model-off run flagged
15 violations, abstained on 47 pairs and passed 40. The labelled scorer
found zero wrongful deductions and 22 of 37 violations were missed through
abstention. If all these pairs belonged to current Accepted attempts in one
lab, the queue would contain 66 pairs, including 4 sampled passes. LeeTKOB
samples independently per lab. The deterministic review test queues 2 of 11
pass pairs and identifies the selected submissions from a fixed seed.

**Where do we stop it?** A TA of the assigned class reviews every violation,
every unsure verdict and a server-drawn 10% of passes rounded up among
the latest attempts. A direct Publish request returns 409 with pending
reviews, 404 for a TA of another class, and 403 for a student. The grade
endpoint releases TA-confirmed deductions only after Publish. This leaves
judging asynchronous and lets the TA review one lab before grades go out.
In the 102-pair example, 36 passes would be unsampled. A false pass in that
group can escape review, which is why we measure recall on labelled data
even when the API gate is operating correctly.

With the 37 violations and 65 passes observed in the live dev-set runs,
treating all 102 pairs as current Accepted attempts in one lab would produce
44 required reviews: 37 violations and 7 sampled passes. The other 58
passes would go unreviewed, which saves TA time while leaving residual risk
from a future false pass. In the actual queue, sampling is per lab.
