# LeeTKOB · PA#5 release guide

**Integration in progress.** The [existing HTTPS host](https://leetkob.18-143-117-147.sslip.io/) returned 200 for [health](https://leetkob.18-143-117-147.sslip.io/health) and 404 for [version](https://leetkob.18-143-117-147.sslip.io/version) before this rollout. The release is verified only when the command below passes against the published tag and all marking roles can sign in.

## Deploy and verify

The following is the target Linux host layout. Confirm the host paths and service names before rollout. Keep the API and worker on the same machine. Both service working directories must resolve to /srv/leetkob/current. Configure the service manager to run Node 22.19 or newer in the 22 series, using `npm start` and `npm run start:worker` respectively. Give the worker access to the Docker runtime. Terminate TLS at the reverse proxy and forward the whole site to 127.0.0.1:3000. The proxy must append the client address to X-Forwarded-For, because the API limits sign-in attempts per address. Disable proxy caching for /version.

- Development uses shell configuration, the default local SQLite path and MODEL_OFF=1. CI uses workflow configuration and the CI secret store. For this layout configure systemd EnvironmentFile paths /etc/leetkob/api.conf for leetkob-api and /etc/leetkob/worker.conf for leetkob-worker. Keep both files root-only, outside Git and the sandbox. Verify the paths against the host before rollout.
- Set NODE_ENV=production, HOST=127.0.0.1, PORT=3000 and a private ACCESS_CODE_SECRET for the API. Disable JUDGE_DEMO. Set the same absolute persistent JUDGE_DB_PATH and MODEL_SPENDING_CAP_USD_PER_LAB for both services. Put provider settings and credentials only in the worker's secret store. Use a persistent OPS_REPORT_DIR for API reports. Follow the [model policy](README.md#model-data-and-cost-pa3-policy).
- Prepare a clean release directory on the host after publishing the tag. Build with dev dependencies available. Preserve the former sandbox image ID and release path for rollback. The script takes a [verified SQLite backup](docs/operations/backup-and-restore.md) while both services are stopped. Submissions still queued stay in SQLite and are judged after the restart. Run it as an operator who can read the database and write to a private backup directory. If a step fails after the stop, start the previous release again with the rollback script.

```sh
set -eu
: "${JUDGE_DB_PATH:?}" "${LEETKOB_BACKUP_DIR:?a new directory outside the repository}"
cd /srv/leetkob
previous=$(readlink -f current)
previous_image=$(docker image inspect --format '{{.Id}}' leetkob-sandbox:pa3)
mkdir -p releases
printf 'previous=%s\nprevious_image=%s\n' "$previous" "$previous_image" > releases/before-pa5.env
git clone --branch pa5 --single-branch https://github.com/bingsu1103/leetkob.git releases/pa5
cd releases/pa5
npm ci --include=dev
npm run build
test "$(cat dist/revision)" = "$(git rev-parse 'pa5^{commit}')"
docker build --tag leetkob-sandbox:pa5 sandbox
sudo systemctl stop leetkob-api leetkob-worker
npm run ops:backup -- --source "$JUDGE_DB_PATH" --out-dir "$LEETKOB_BACKUP_DIR"
npm run ops:verify-restore -- --backup-dir "$LEETKOB_BACKUP_DIR" --out "$LEETKOB_BACKUP_DIR.json"
# The worker runs the image tagged pa3. Its tag name has not changed since PA#3.
docker tag leetkob-sandbox:pa5 leetkob-sandbox:pa3
ln -sfn "$PWD" /srv/leetkob/current.next
mv -Tf /srv/leetkob/current.next /srv/leetkob/current
sudo systemctl start leetkob-api leetkob-worker
curl -fsS --retry 8 --retry-connrefused --retry-delay 2 --max-time 3 http://127.0.0.1:3000/health
node scripts/verify-release.mjs https://leetkob.18-143-117-147.sslip.io pa5
```

The script saves the previous path and image ID in `releases/before-pa5.env` for rollback. Verify the worker heartbeat. Sign in separately as the marking admin, TA and two distinct students. Confirm class access for the TA and both students, submit a synthetic solution and check that the other student cannot access its private data. Verify dashboard access in a separate read-only session. Create its signed code on the host with `node scripts/access-code.mjs viewer:marker`, with ACCESS_CODE_SECRET loaded from the API configuration. The code opens only the operations pages and endpoints. Send marking access privately to Nhật Đạt for the ZIP only. Check the receipt, final result and trace before reopening traffic. Keep pa5 live through 30 December 2026 at 22:00 ICT. A different revision during marking fails the release check.

### Add a second worker

Queue wait was the first bottleneck in the [local rehearsal](load/RESULT.md#local-sandbox-rehearsal--21-december-2026-utc). Two workers drained the same 80 submissions 28.8% faster. Run the public baseline with one worker, then add the second and repeat. Leases keep each job on one worker and both share the model budget in SQLite. Each worker can hold one sandbox container of 1 CPU and 256 MB, so check the host's free capacity first.

```sh
sudo cp "$(systemctl show -p FragmentPath --value leetkob-worker)" /etc/systemd/system/leetkob-worker-2.service
sudo systemctl daemon-reload
sudo systemctl enable --now leetkob-worker-2
```

Copy any drop-in configuration too. The dashboard should show two active workers. From then on stop and start both units in the deployment, rollback and alert drill commands.

## Roll back

Close writes, stop both units and preserve the current SQLite database. Confirm schema compatibility with the previous release on a copy. If incompatible, follow the backup runbook to restore into a new path, reconcile subsequent writes and point both units to the verified database before starting. The script reads the values that deployment saved.

```sh
set -eu
. /srv/leetkob/releases/before-pa5.env
sudo systemctl stop leetkob-api leetkob-worker
docker tag "$previous_image" leetkob-sandbox:pa3
ln -sfn "$previous" /srv/leetkob/rollback.next
mv -Tf /srv/leetkob/rollback.next /srv/leetkob/current
sudo systemctl start leetkob-api leetkob-worker
curl -fsS --retry 8 --retry-connrefused --retry-delay 2 --max-time 3 http://127.0.0.1:3000/health
curl -fsS https://leetkob.18-143-117-147.sslip.io/health
```

Compare the version with the previous SHA if supported. On a legacy release verify the running process directories and Git revision. Check login, worker heartbeat and a synthetic verdict again. A rollback to a pre-PA5 release is an incident during marking.

## Walkthrough and FAQ

Record the tagged HTTPS site in one take under ten minutes. Verify the release first, prepare separate signed-in browser profiles for the TA and two marking students, and hide all login information. Use a fresh lab with a deadline about three minutes after opening. Keep the clock visible. Avoid cuts, clock changes and direct database edits.

1. **0–2 min · TA.** In an assigned class create “Sort a pair” with input `2 1` and output `1 2`. Add “Do not call \`std::sort\`.” (2 points) and “Sort in place.” (3 points). Preview, save and open submissions. See [FAQ-01](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-01), [FAQ-06](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-06) and [FAQ-07](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-07).
2. **2–4 min · Students.** Use the two synthetic programs from the [C2 test](test/pa5-product.test.ts). A sorts the input array with std::sort and B produces no output. Show the two receipts and automatic updates to AC and WA. Show public constraints and deduction amounts, with review decisions still hidden. See [FAQ-02](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-02), [FAQ-03](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-03), [FAQ-04](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-04), [FAQ-05](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-05) and [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08).
3. **4–5 min · Before Publish.** Show that A has no appeal action yet. The HTTP test checks that filing early returns 404 with `appeal-not-found`, as the [contract](docs/contract/product-workflows.md) lists. After the deadline show that pending reviews still block Publish. See [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12) and [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13).
4. **5–7 min · TA.** Resolve every pending decision. For this synthetic demonstration confirm the call ban and deliberately misclassify the in-place rule for the later correction. Cite the sort line and enter a reason for each. Publish once. See [FAQ-09](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09), [FAQ-10](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10) and [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12).
5. **7–8 min · Students.** Show A's 5/10 and both deductions. B cannot appeal A's work. The HTTP test checks the same 404 as an invisible resource. A files two separate appeals within seven days, questioning the ban for a pair and explaining that the original array is sorted in place. See [FAQ-11](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11) and [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13).
6. **8–9½ min · Decisions.** Keep A's grade page open beside the TA. It refreshes every five seconds. Reject the first because the ban applies to every size. Show the unchanged grade. [FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14) forbids student reopening. Filing the same appeal again returns the original and a changed reason gets 409. Accept the second because the input array itself was sorted. Show both decisions, reviewer, time and reasons, then A's revised 8/10 and remaining two-point deduction, updated without a reload. See [FAQ-11](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11), [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12) and [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13).

The [browser test](e2e/appeal-journey.spec.ts) shows the queued state, the automatic verdict, the revised grade appearing without a reload and the decision audit in both roles. The [authoring test](e2e/lab-authoring.spec.ts) covers draft visibility and opening. The HTTP test uses synthetic judge completions. The public video link is pending deployment of tag `pa5`.

## Operations and load

Sign in with the viewer code to open the [dashboard](https://leetkob.18-143-117-147.sslip.io/#/ops/metrics). These features are implemented and tested locally. The public host still needs the release.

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

**Reconcile a load run.** Request `/ops/metrics?from=<start>&to=<end>` with the UTC times of the run, or choose the range on the dashboard. The lab's row counts every submission accepted in that range, including any whose response never reached the client. Compare `accepted` and `students` with the client report. A clean run has `final` equal to `accepted`, `duplicateSubmissions` (rows beyond one per student) and `duplicateFinals` (completions beyond one per row) both 0. `reclaims` counts jobs that ran again after a failure or a lost lease. `firstAcceptedAt` to `lastAcceptedAt` is the server-side send window. `drainMs` runs from the first acceptance to the last completion and stays null until every row is final. `modelSubmissions`, `modelCalls` and `runCostUsd` give model use and measured spend for the run, and `spent`, `reserved` and `cap` the lab's running totals.

**SLO.** At least 95% of accepted submissions reach a stored judge verdict within 60 seconds. Every minute the API evaluates submissions accepted between 16 minutes and 1 minute ago. Missing verdicts count as misses, so a stopped worker also raises the alert. Below 95% for a nonempty cohort it opens one alert, logs `slo.fired`, and stores the time, counts and up to 20 trace IDs. It logs `slo.resolved` when a nonempty cohort recovers. An empty cohort is no data and leaves the alert as it is. `/ops/alerts` keeps the history. To record one firing on the public host, follow the [alert drill](docs/operations/slo-alert-drill.md). No public firing is claimed yet.

Use the [C4 operator and client instructions](load/README.md) and [run record](load/RESULT.md). The [earlier local drill](docs/operations/load-test.md) used a different setup. The official run requires 80 separate students, sandbox enforcement and public HTTPS.

## Incident

[CI rehearsal, 1 December 2026](docs/postmortem/2026-12-01-semantic-recall.md) · [regression check](test/semantic-recall.test.ts)
