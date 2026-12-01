# PA#4 · Evaluation and human review

## CI evidence

- [PA#4 pull request](https://github.com/bingsu1103/leetkob/pull/7)
- [Required checks on main](https://github.com/bingsu1103/leetkob/settings/branches)
  include `quality-gate` and `constraint-eval`. Main requires approval and
  CODEOWNERS review where applicable.
- [Fail-closed configuration run](https://github.com/bingsu1103/leetkob/actions/runs/46687862654)
  stopped because the repository had no model key. A checker regression that
  failed the published metrics and its subsequent fix are still pending.
- Ten independent cases entered history in `d1bb6ee`. They cover four trap
  passes, three comment-injection violations, and three disguised violations.
- The published dev-set Git tree and both rubric SHA-256 hashes are checked
  before the checker runs. Fork PRs fail the live check without secrets. After
  review, a maintainer can mirror the revision to a trusted internal branch
  and replace the fork PR with an internal PR.

Three live runs of the same PA#4 revision, their changed-pair counts, recall
and unsure ranges, actual provider cost per run, and the `pa4` tag CI link
are pending. The workflow has a three-repeat mode and writes these statistics
from fresh predictions and provider usage. Each run evaluates both datasets
independently and fails if either misses a published threshold.

## Marking run

The entrypoint and build commands are in the [README](README.md#pa4-evaluation-and-marking).
The only model host required is `api.openai.com:443`. This command
was tested with `MODEL_OFF=1` on the published set and the ten independent
cases. All 112 pairs received a prediction.

| Dataset                | Wrongful |        Recall |         Unsure | Scorer exit |
| ---------------------- | -------: | ------------: | -------------: | ----------: |
| Published dev set      |        0 | 15/37 (40.5%) | 47/102 (46.1%) |           1 |
| Independent PA#4 cases |        0 |      0/6 (0%) |   10/10 (100%) |           1 |

The [PA#3 9Router run](docs/evidence/pa3-live-9router/eval.txt) reported
0 wrongful deductions, 37/37 recall and 0/102 unsure on the same published
dev set. That result precedes the PA#4 schema change and uses a different
provider route. PA#4 live performance on the dev or held-out set is unverified.

## Guardrails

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
