# LeeTKOB · PA#5 release guide

**Public candidate history, 22 December 2026.** [LeeTKOB](https://leetkob.judge-labs.workers.dev/) served [commit 5c95044](https://github.com/bingsu1103/leetkob/commit/5c95044db853e2203364abf41c39ee0544606dc8) at [GET /version](https://leetkob.judge-labs.workers.dev/version). [GET /health](https://leetkob.judge-labs.workers.dev/health) and the public SHA check passed on the team domain after the EC2 rollout at 14:40 UTC. Repeat the checks below against the published `pa5` tag before claiming C1. Keep that revision online through 30 December 2026 at 22:00 ICT.

**Direct Go candidate.** At 16:16 UTC the API and judge switched to `0845aa05a5f4a72b2ba88e7fff73955bd38f3913` from the local release branch. A verified database backup preceded the switch. The public health and revision checks passed. Receipt `a0794e24-056f-46f5-80d6-87211e375b7c` was AC in 4.234 seconds, with one hard-rule pass and one semantic pass. GLM-5.3-Flash returned log ID `01a29e8a-2ad1-7906-b523-d20c5b9bd67e` in 1.604 seconds, using 183 input and 16 output tokens. The local ledger recorded USD 0.000036. Go reported USD 0.00003545 of allowance and USD 0 balance debit.

**Demo model.** For subsequent demos, configure both workers with `MODEL_NAME=deepseek-v4.1-flash` through OpenCode Go. Keep the router stopped. Check the model and log ID in a new synthetic trace before recording. The earlier GLM load measurements describe the tested candidate only. The required CI evaluation still uses GLM.

**Marking accounts.** Four distinct HTTPS sessions opened the PA5 Marking class as admin, TA and two students. The TA created an echo lab. Student A's retry with the same key returned the same receipt. Student B received 404 before and after the sandbox returned AC. The viewer could read metrics, the active worker and [the trace](#operations-and-load), and received 401 for accounts and personal submissions. Search for synthetic submission `5bea18f3-7316-4123-898f-4bb4c0131e24`. Two HTTP requests shared one receipt, one claim, one sandbox completion and one saved verdict. This check had no constraints or model calls. Keep marking credentials in the private ZIP-only ACCESS.md.

**Final candidate check, 23 December 2026.** At 12:00 UTC the site served [480fed4](https://github.com/bingsu1103/leetkob/commit/480fed4db563f86ca275f4420ab4f218551135f2) and the release check passed. Requests to protected routes without a session, or with unsigned and forged codes, returned 401. The read-only viewer saw both load runs, alert 1 with its trace links and two active workers. The last 24 hours held 6,929 requests with no server errors.

**Changes since that check.** The tagged revision adds the [role overviews and account confirmations](docs/WEB-PLAN.md) with two read-only progress routes. Judging, constraint checking, publication, the sandbox and the database schema are the same as in `480fed4`. The load runs used `0845aa0` with GLM. The only later change to the judging path is the model adapter's DeepSeek support.

## Team HTTPS endpoint

Use `https://leetkob.judge-labs.workers.dev` directly for the UI, API, dashboard and load client. Sign in again after changing hosts. The legacy site redirects browser reads and rejects direct writes. The PA4 model route is separate. Its 9Router container is currently stopped.

The Cloudflare Worker `leetkob` forwards requests to the existing HTTPS origin without caching or following redirects. The EC2 Nginx configuration in `/etc/nginx/leetkob-sites/` checks the [Cloudflare source ranges](https://www.cloudflare.com/ips/), CF-Worker zone and team host marker before forwarding the public Host and client address. Keep the origin certificate, its DNS mapping and the HTTP renewal challenge active. When changing origin settings, check `nginx -t`, reload Nginx and test a full session on the public hostname. A normal release only changes the EC2 build.

The [Workers Free request allowance](https://developers.cloudflare.com/workers/platform/limits/) is shared across the account. Check remaining requests before running the load client. Each poll uses a request.

## Deploy and verify

Development uses shell settings, local SQLite and MODEL_OFF=1. CI uses the workflow and CI secret store. Production runs Node 22.23.5 on EC2. Nginx terminates TLS and forwards to 127.0.0.1:3000 with X-Forwarded-For set to the client address. Keep /version uncached. The certificate renewal timer is `leetkob-domain-cert-renew.timer`.

| Service        | Entry point                                   | systemd EnvironmentFile |
| -------------- | --------------------------------------------- | ----------------------- |
| leetkob-api    | node dist/bootstrap/http-api.bootstrap.js     | /etc/leetkob/access.env |
| leetkob-worker | node dist/bootstrap/judge-worker.bootstrap.js | /etc/leetkob/worker.env |

Keep both configuration files private and outside Git and Docker. Configure production mode, disable JUDGE_DEMO, keep ACCESS_CODE_SECRET on the API and provider settings on the worker. Both units use `/var/lib/leetkob/submissions.sqlite` and must agree on MODEL_SPENDING_CAP_USD_PER_LAB. The API writes reports to `/var/lib/leetkob/reports`. Follow the [model policy](README.md#model-data-and-cost-pa3-policy).

The demo uses `99-pa5-go.conf` in the service drop-in directories. It sets WorkingDirectory after the earlier overrides. **Update that effective setting on every unit when changing releases.** Workers use a separate root-only EnvironmentFile at `/etc/leetkob/opencode-go.conf`. The earlier pause override removes router credentials. The final worker command sets MODEL_PROVIDER=opencode-go, MODEL_NAME=deepseek-v4.1-flash and MODEL_OFF=0 via /usr/bin/env before launching Node. Keep 9Router stopped. To roll back to the paused candidate, stop both workers and the API, move the 99 drop-ins out of the unit directories, reload systemd, then restart the original API and one worker after checking compatibility.

1. After pushing the tag, build a fresh checkout on the host. Run the commands below as the service user with write access to the releases directory. For a candidate, substitute the approved main SHA for the tag in the verification command and clone main. Check HEAD against that SHA before installing.

   ```sh
   set -eu
   cd /opt/leetkob/releases
   stage=$(mktemp -d ./pa5-build.XXXXXXXX)
   git clone --depth 1 --branch pa5 --single-branch https://github.com/bingsu1103/leetkob.git "$stage"
   cd "$stage"
   sha=$(git rev-parse 'refs/tags/pa5^{commit}')
   test "$(git rev-parse HEAD)" = "$sha"
   npm ci --include=dev --no-audit --no-fund
   npm run build
   test "$(cat dist/revision)" = "$sha"
   cd ..
   test ! -e "$sha"
   mv -T "$stage" "$sha"
   ```

2. Record the current WorkingDirectory of each unit and the image ID from `docker image inspect --format '{{.Id}}' leetkob-sandbox:pa3`. Save the current release drop-ins outside the unit directories. Check the new and previous APIs against a disposable copy of a [verified backup](docs/operations/backup-and-restore.md) on an unused loopback port. The candidate reused the existing image because the sandbox tree matched the previous release. If it changes, build and test a separate image before switching.
3. As the operator, stop `leetkob-api` and all workers. From the new directory run both backup and restore verification commands in the [backup guide](docs/operations/backup-and-restore.md) as `leetkob`, using the shared database and a fresh private directory outside Git. On failure restart the previous units. Keep the verified backup and release record for rollback.
4. For each unit set `WorkingDirectory=/opt/leetkob/releases/<full SHA>` under `[Service]` in the last active release drop-in (currently `/etc/systemd/system/<unit>.service.d/99-pa5-go.conf`). Preserve the production settings above. If the image changed, tag the tested image as `leetkob-sandbox:pa3`, the worker's runtime tag. Run `sudo systemctl daemon-reload`, then `sudo systemctl start leetkob-api`. Check loopback health, then start `leetkob-worker` and any second worker.
5. Verify from a checkout with the published tag. Check that both process working directories match the tag, both use the same database and the dashboard shows a recent heartbeat. Repeat the marking-account checks above. Hand access to the submission coordinator privately. If a check fails, follow [Roll back](#roll-back).

   ```sh
   node scripts/verify-release.mjs https://leetkob.judge-labs.workers.dev refs/tags/pa5
   ```

### Add a second worker

Queue wait was the first bottleneck in the [local rehearsal](load/RESULT.md#local-sandbox-rehearsal--21-december-2026-utc). Two workers drained the same 80 submissions 28.8% faster. The public baseline used one worker. The repeat used two. Use this procedure only when the second unit is absent. Leases keep each job on one worker and both share the model budget in SQLite. Each worker can hold one sandbox container of 1 CPU and 256 MB, so check the host's free capacity first.

```sh
set -eu
second=/etc/systemd/system/leetkob-worker-2.service
sudo test ! -e "$second"
sudo test ! -e "$second.d"
sudo cp "$(systemctl show -p FragmentPath --value leetkob-worker)" "$second"
sudo cp -a /etc/systemd/system/leetkob-worker.service.d "$second.d"
sudo systemctl daemon-reload
test "$(systemctl show -p WorkingDirectory --value leetkob-worker)" = "$(systemctl show -p WorkingDirectory --value leetkob-worker-2)"
sudo systemctl enable --now leetkob-worker-2
```

The dashboard should show two active workers. From then on stop and start both units in the deployment, rollback and alert drill commands.

## Roll back

1. Stop writes, the API and every worker. Preserve the current database. Check the previous build on a copy first. If incompatible, [restore the verified snapshot](docs/operations/backup-and-restore.md) to a new path and reconcile subsequent writes before pointing all units at it.
2. Restore each saved drop-in and the previous image with `docker tag "$previous_image" leetkob-sandbox:pa3`. For the first candidate switch only, moving the new 95-pa5-release.conf files outside the unit directories reactivates the original 90-pa4-release.conf files for `cac7a24`. For the tagged release restore the candidate's drop-ins instead.
3. Run `sudo systemctl daemon-reload` and `sudo systemctl start leetkob-api leetkob-worker`. Restart the additional worker if previously active. Check HTTPS health, process directories, heartbeat, sign-in and a synthetic verdict. Run the release verifier with the saved SHA when supported. PA4 lacked /version. Record any departure from the tagged SHA during marking as an incident.

## Walkthrough and FAQ

The [live rehearsal](docs/evidence/pa5-c2.json) on 22 December used two AC submissions. Both Go decisions were pass. The TA deliberately confirmed an incorrect deduction on the synthetic first submission to demonstrate correction. Publication returned 409 until all four checks were reviewed, including the second student’s passes. The first score changed from 5 to 5 to 8, while the peer retained 10. Early and cross-account appeals returned 404. A repeated appeal returned the original ID and an edited retry returned 409.

**Video.** The [walkthrough](https://youtu.be/R1cSQYDTgFo) was recorded on the public site on 23 December 2026, with the clock near 16:12 ICT at the appeal decision. It runs 14 minutes 6 seconds and predates tag `pa5`. We planned at most ten minutes on the tagged release and did not record it again.

| Time                                        | On screen                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------------------- |
| [1:20](https://youtu.be/R1cSQYDTgFo?t=80)   | The TA signs in and creates a lab with four tests, a call ban and an in-place rule |
| [6:36](https://youtu.be/R1cSQYDTgFo?t=396)  | Two students submit. Both results change from waiting to AC without a reload       |
| [7:44](https://youtu.be/R1cSQYDTgFo?t=464)  | The TA reviews the evidence line, decides every item and publishes                 |
| [10:12](https://youtu.be/R1cSQYDTgFo?t=612) | Each student reads the published grade, one with a two-point deduction             |
| [11:12](https://youtu.be/R1cSQYDTgFo?t=672) | The student appeals. The TA rejects it with a reason, time and reviewer            |

The video does not show an accepted appeal, a refused early appeal or a refused appeal against another student's work. The [HTTPS rehearsal](docs/evidence/pa5-c2.json) recorded all three on the public site on 22 December. The [HTTP test](test/pa5-product.test.ts) and [browser test](e2e/appeal-journey.spec.ts) repeat the flow.

**Reproduce all six steps.** Use separate signed-in browser profiles for the TA and two marking students, and a fresh lab with a deadline about three minutes after opening. The times are a guide.

1. **0–2 min · TA.** In an assigned class create “Sort a pair” with input `2 1` and output `1 2`. Add “Do not call \`std::sort\`.” (2 points) and “Sort in place.” (3 points). Preview, save and open submissions. See [FAQ-01](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-01), [FAQ-06](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-06) and [FAQ-07](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-07).
2. **2–4 min · Students.** Use the two synthetic programs from the [C2 test](test/pa5-product.test.ts). A sorts the input array with std::sort and B produces no output. Show the two receipts and automatic updates to AC and WA. Show public constraints and deduction amounts, with review decisions still hidden. See [FAQ-02](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-02), [FAQ-03](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-03), [FAQ-04](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-04), [FAQ-05](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-05) and [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08).
3. **4–5 min · Before Publish.** Show that A has no appeal action yet. The HTTP test checks that filing early returns 404 with `appeal-not-found`, as the [contract](docs/contract/product-workflows.md) lists. After the deadline show that pending reviews still block Publish. See [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12) and [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13).
4. **5–7 min · TA.** Resolve every pending decision. For this synthetic demonstration confirm the call ban and deliberately misclassify the in-place rule for the later correction. Cite the sort line and enter a reason for each. Publish once. See [FAQ-09](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09), [FAQ-10](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10) and [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12).
5. **7–8 min · Students.** Show A's 5/10 and both deductions. B cannot appeal A's work. The HTTP test checks the same 404 as an invisible resource. A files two separate appeals within seven days, questioning the ban for a pair and explaining that the original array is sorted in place. See [FAQ-11](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11) and [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13).
6. **8–9½ min · Decisions.** Keep A's grade page open beside the TA. It refreshes every five seconds. Reject the first because the ban applies to every size. Show the unchanged grade. [FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14) forbids student reopening. Filing the same appeal again returns the original and a changed reason gets 409. Accept the second because the input array itself was sorted. Show both decisions, reviewer, time and reasons, then A's revised 8/10 and remaining two-point deduction, updated without a reload. See [FAQ-11](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11), [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12) and [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13).

The [browser test](e2e/appeal-journey.spec.ts) shows the queued state, the automatic verdict, the revised grade appearing without a reload and the decision audit in both roles. The [authoring test](e2e/lab-authoring.spec.ts) covers draft visibility and opening. The HTTP test uses synthetic judge completions.

## Operations and load

Sign in with the viewer code to open the [dashboard](https://leetkob.judge-labs.workers.dev/#/ops/metrics).

**Trace a submission.** Paste its ID into "Trace theo mã bài nộp", or request `/ops/events?traceId=<submission ID>`. The same ID links every step:

| Step                    | Records                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `submission.received`   | HTTP request ID and duration                                                          |
| `judge.claimed`         | Time since acceptance (`judge.reclaimed` when a failed or expired attempt runs again) |
| `sandbox.completed`     | Docker compile and test duration, verdict                                             |
| `hard-rules.completed`  | Syntax fact extraction and ban list duration                                          |
| `model.completed`       | One per call: model, outcome, latency, tokens, cost, provider request ID              |
| `constraints.completed` | Semantic decisions and how many were unsure                                           |
| `judge.completed`       | Verdict saved, duration of the attempt that produced it                               |
| `judge.failed`          | An attempt that will be retried                                                       |

The API and worker also print one JSON line per event with `time`, `level`, `service`, `event` and `id`. Filter either service log by the submission ID. An allow-list keeps prompts, source, student identities and credentials out of both.

**Reconcile a load run.** Request `/ops/metrics?from=<start>&to=<end>` with the UTC times of the run, or choose the range on the dashboard. The lab's row counts every submission accepted in that range, including any whose response never reached the client. Compare `accepted` and `students` with the client report. A clean run has `final` equal to `accepted`, `duplicateSubmissions` (rows beyond one per student) and `duplicateFinals` (completions beyond one per row) both 0. `reclaims` counts jobs that ran again after a failure or a lost lease. `firstAcceptedAt` to `lastAcceptedAt` is the server-side send window. `drainMs` runs from the first acceptance to the last completion and stays null until every row is final. `modelSubmissions`, `modelCalls` and `runCostUsd` give model use and rounded ledger cost for the run, and `spent`, `reserved` and `cap` the lab's running totals.

**SLO.** At least 95% of accepted submissions reach a stored judge verdict within 60 seconds. Every minute the API evaluates submissions accepted between 16 minutes and 1 minute ago. Missing verdicts count as misses, so a stopped worker also raises the alert. Below 95% for a nonempty cohort it opens one alert, logs `slo.fired`, and stores the time, counts and up to 20 trace IDs. It logs `slo.resolved` when a nonempty cohort recovers. An empty cohort is no data and leaves the alert as it is. `/ops/alerts` keeps the history. To record one firing on the public host, follow the [alert drill](docs/operations/slo-alert-drill.md). The [public alert](docs/evidence/pa5-slo-alert/alert-fired.json) fired on the one-worker burst at 16:23:13 UTC. The [dashboard](docs/evidence/pa5-slo-alert/alert-fired.png) shows the linked trace, provider latency and queue. Only 16 of 83 eligible submissions met the target. The burst itself supplied the missed deadlines, so no worker pause was necessary.

**Recovery.** Submission `dfb244c0-932b-4dee-992e-ed4bdbf4328d` was accepted at 16:39 UTC and reached AC in 2.231 seconds without a model call. When the second burst aged out, the [same alert closed](docs/evidence/pa5-slo-alert/alert-resolved.json) at 16:47:13 UTC on one eligible submission out of one. The [API log](docs/evidence/pa5-slo-alert/slo.jsonl) followed the stored times by 4 ms on opening and 3 ms on resolution. This shows the alert lifecycle. The [two load cohorts](docs/evidence/pa5-slo-alert/burst-slo.json) still missed the latency target.

Use the [C4 operator and client instructions](load/README.md) and [run record](load/RESULT.md). The [earlier local drill](docs/operations/load-test.md) used a different setup. In both public bursts the server stored 80 AC verdicts from distinct students, with no duplicate writes or completions. Queue drain improved from 341.608 seconds to 190.125 seconds. The [billing records](load/RESULT.md) distinguish the Go allowance from the dashboard ledger.

After [preparing a dedicated cohort](load/README.md#operator-preparation), run from a separate machine with `private_dir` pointing to its private input directory. Use a fresh cohort for each comparison and reserve another for marking.

```sh
docker build --tag leetkob-load:pa5 load
docker run --rm -i --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  leetkob-load:pa5 https://leetkob.judge-labs.workers.dev \
  < "$private_dir/students.json" > run.json
```

## Incident

[CI rehearsal, 1 December 2026](docs/postmortem/2026-12-01-semantic-recall.md) · [regression check](test/semantic-recall.test.ts)
