# Incident report

Use UTC timestamps. Report aggregate impact and store sensitive evidence in the
approved incident location with access limited to authorized responders.

## Summary and impact

- Incident or drill name
- Date, environment, release or commit, and incident owner
- Affected services, time window, and aggregate impact on submissions, verdicts,
  grades, appeals, or notifications
- Data loss or duplication observed and any reconciliation still pending
- Current service status and time normal operations resumed

## Detection and timeline

Record the first signal, when someone noticed it, and the actions and their
effects. Include backup verification, process restarts, lease expiration,
service recovery, and any follow-up checks that took place.

| Time (UTC) | Signal or action | Observation and evidence | Responder |
| ---------- | ---------------- | ------------------------ | --------- |
|            |                  |                          |           |

## Recovery and verification

- Verified backup time, restore check time, integrity result, and migration version
- Approved and measured RPO, plus any unreconciled interval
- Approved and measured RTO, plus any time spent waiting for recovery checks
- Receipt replay, one committed verdict, grade revision history, appeal status,
  and notification deduplication results
- Decision to reopen traffic, decision owner, and remaining risks

## Cause and follow-up

Describe the conditions that triggered the incident, what delayed detection or
recovery, and which safeguards worked. Give each corrective action a named
owner, due date, and a check that will close it.

| Corrective action | Owner | Due date | Verification | Status |
| ----------------- | ----- | -------- | ------------ | ------ |
|                   |       |          |              |        |
