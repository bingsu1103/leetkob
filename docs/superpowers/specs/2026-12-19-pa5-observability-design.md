# PA#5 observability design

Owner: Nhật Đạt, branch `feat/pa5-observability`. Requirements come from
[the PA#5 plan](../../PA5-PLAN.md) and the SLO proposed in
[PA5.md](../../../PA5.md). The PA#5 rubric is not in the repository, so it
has not been checked against this design.

## Goal

A marker can take one submission ID and see every step from HTTP to the stored
verdict with its duration, model, tokens and cost. The same data feeds a
dashboard and an alert that records when it fired and when it resolved.

## Approaches

| Approach                                       | Trade-off                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Extend `/ops` and the SQLite events (selected) | No new dependency or service. Trace, spend and alerts share one database and can be reconciled. Charts stay simple.                                    |
| Prometheus and Grafana                         | Better charts and built-in alerts, but more services on the judging host just before the load run, and submission traces would still need custom code. |

## Design

- **Trace.** `operations_events` gains an `attributes` JSON column filtered by an
  allow-list. New kinds cover the sandbox run, the hard rules, each model call and
  the constraint check. `judge.claimed` carries the queue wait. `judge.failed`
  carries the submission ID whenever one was claimed.
- **Logs.** One JSON line per event with `time`, `level`, `service`, `event` and
  `id`. Prompts, source, identities, raw paths and keys are never written.
- **Request metrics.** The API counts requests in memory by minute, route pattern
  and status class, then flushes to SQLite. A crash loses at most one flush interval.
- **Dashboard data.** `GET /ops/metrics?from&to` returns requests, judging, model,
  unsure rate, per-lab run counts with spend and cap, the SLO and alert history.
- **SLO.** At least 95% of submissions accepted between 16 minutes and 1 minute ago
  have a stored verdict within 60 seconds. The API evaluates it every minute, so a
  dead worker still raises the alert. An empty cohort is no data.
- **Read-only access.** A signed `viewer:<name>` code is accepted by `/ops` only.
  Every other endpoint treats it as unauthenticated. No account migration is needed.

## Not included

External notification (email or chat), long-term metric storage and a general
tracing library.
