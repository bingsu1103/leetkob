# C4 run record

## Public HTTPS evidence pending

On 21 December 2026 the public [health endpoint](https://leetkob.18-143-117-147.sslip.io/health) returned 200 and [/version](https://leetkob.18-143-117-147.sslip.io/version) returned 404. No public submissions were sent. Verify the deployed SHA and prepare the dedicated cohort before the authorized [Docker run](README.md).

| Evidence                                                           | Baseline | Repeat  |
| ------------------------------------------------------------------ | -------- | ------- |
| UTC start, HTTPS URL, /version SHA, client revision and stdout     | Pending  | Pending |
| Accepted, distinct receipts, stored submissions and final verdicts | Pending  | Pending |
| HTTP errors per status, timeouts, duplicate writes and completions | Pending  | Pending |
| Send window, p50, p95 and queue drain                              | Pending  | Pending |
| Submissions using the model, calls, measured USD and per-lab cap   | Pending  | Pending |
| Dashboard screenshot during the burst, bottleneck and change link  | Pending  | Pending |

## Reconciliation with operations

Confirmed by Nhật Đạt on 21 December 2026. The lab row of [/ops/metrics](../PA5.md#operations-and-load) reports these counts for the run interval, so the read-only viewer can check them without database access.

- Use the lab ID, UTC interval and receipt IDs in stdout. Keep the class idle apart from the 80 students. Record the server's first and last acceptance timestamps as well as the client's last POST start relative to the first.
- Count 202 receipts and distinct receipt IDs separately. An HTTP retry returning the original ID for one student is one write. For each student in this lab and run count stored rows beyond one as duplicates. Also count completion events beyond one per submission. Reclaims alone are retries. Reconcile the whole cohort, including rows whose response never reached the client.
- Client latency starts at each student's first POST and ends at the first observed final verdict. Report nearest-rank p50 and p95 for completed submissions with the denominator. Polling adds up to roughly two seconds plus transport. Drain runs from the first stored submission until the last committed result of the cohort. An incomplete cohort has no drain time.
- Record all HTTP errors by status, including recovered 429s. Require 80 distinct final results in under 900 seconds, one submission per student within ten seconds, zero duplicates and zero 5xx.
- Filter model telemetry by the same lab and receipt IDs. Count distinct submissions separately from provider requests. Sum actual charges including retries. Capture starting and ending cumulative lab spend and configured cap, plus any reservations outstanding. Keep request IDs in the approved evidence store. Do not infer spend from AC counts, estimates or a missing dashboard.

## Local sandbox rehearsal · 21 December 2026 UTC

Node 22.22.0, synthetic accounts, one integer test, one hard rule and one semantic rule. Both runs used the same disposable lab with new submission keys. The sandbox image was `sha256:a96240ff63370e0a4b3f115f9f3d0dc76068f6e58f6e68b63eb30af7808a495b`. Both API processes used a local build based on `b3a5a50` with uncommitted changes. The reported SHA was null. The [client and two-worker procedure](https://github.com/bingsu1103/leetkob/commit/d3b51d0951a246d743a48f6a1266e348e583eda5) are recorded in commit `d3b51d0`.

The client figures below come from the linked stdout files. The database timestamps, completions, reclaims, judge durations and the 160-row count come from Bảo An's operator check. No file in the repository preserves those readings. For the public run save the `/ops/metrics` response for the run interval beside the stdout.

The first bottleneck was queue wait. All 80 writes landed within 471 ms while one worker took an average 2,246 ms per job. The second run used two processes against the same SQLite database without changing sandbox limits. The first client ran directly on the host. The second ran in Docker with a local loopback relay to the Mac host. These are end-to-end observations with different client transports. Background validation also shared the machine.

With MODEL_OFF=1 there were zero provider calls, zero submissions sent to a provider and USD 0 spent. The application's default lab cap is USD 0.50. This does not measure provider latency or validate the deployed cap.

| Local measurement                                      | [One worker · stdout](evidence/local-one.json) | [Two workers · stdout](evidence/local-two.json) |
| ------------------------------------------------------ | ---------------------------------------------: | ----------------------------------------------: |
| Burst start UTC                                        |                                   10:30:29.118 |                                    10:34:44.127 |
| Client POST start spread                               |                                          33 ms |                                           43 ms |
| Database submission timestamp spread                   |                                         471 ms |                                          265 ms |
| Logged in / attempted / accepted                       |                                   80 / 80 / 80 |                                    80 / 80 / 80 |
| Distinct receipts / stored rows / AC                   |                                   80 / 80 / 80 |                                    80 / 80 / 80 |
| Duplicate writes / duplicate completions / reclaims    |                                      0 / 0 / 0 |                                       0 / 0 / 0 |
| HTTP errors including 429 and 5xx / timeouts           |                                          0 / 0 |                                           0 / 0 |
| p50 / p95 to observed result                           |                            92,347 / 170,416 ms |                             58,262 / 124,425 ms |
| Last result observed                                   |                                     180,607 ms |                                      128,936 ms |
| First stored submission to last judge completion event |                                     180,193 ms |                                      128,234 ms |
| Mean judge duration per job                            |                                       2,246 ms |                                        3,194 ms |

The independent operator check counted 160 rows across both runs. Each set of 80 receipt IDs matched 80 distinct students and 80 distinct completion events with one claim each. The second run drained 28.8% faster even though each job took longer on average. The [local dashboard at 10:34:51 UTC](evidence/local-dashboard.png) showed 78 waiting and two active workers. The stale heartbeat belonged to the stopped baseline worker. The change to apply on the public host is the [second worker](../PA5.md#add-a-second-worker). The linked JSON preserves the client stdout fields with formatting applied.
