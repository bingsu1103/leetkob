# Judging SLO alert drill

A load burst can trigger this alert without pausing any worker. See [the observed public alert](../../PA5.md#operations-and-load) for the 22 December run. Use the following manual drill only for a separate reproduction. It stops judging for about three minutes. Run it before the marking window opens on 24 December, outside the load run and with Gia An's agreement. Use one synthetic marking student. Do not use real student accounts.

## Fire

Start only when `/ops/alerts` shows no open alert. An open alert keeps the counts and trace IDs from the moment it fired, so a drill during one adds nothing. If the load run left one open, wait 16 minutes, submit one program and let it resolve.

1. On the host, note the time and stop the worker. Stop both units if a second worker runs. The API keeps evaluating the SLO.

   ```sh
   date -u +%FT%TZ
   sudo systemctl stop leetkob-worker
   ```

2. As the synthetic student, submit one echo program to an open lab through the HTTPS site. Copy the receipt ID.
3. Wait three minutes. The submission joins the cohort after one minute and the API evaluates every minute. The verdict is missing, so the cohort is 0 of 1 within 60 seconds.
4. Read the alert with the viewer code and save the response. Load the code from a private file. Do not paste it into the shell history.

   ```sh
   curl -fsS -H "Authorization: Bearer $(cat ~/viewer.code)" \
     https://leetkob.judge-labs.workers.dev/ops/alerts > alert-fired.json
   sudo journalctl -u leetkob-api --since "10 min ago" -o cat | grep '"slo.fired"'
   ```

   Expect one open alert whose `traceIds` contains the receipt ID. Its `firedAt` matches the `time` field of the `slo.fired` log line. The API logs the time a few milliseconds after it stores `firedAt`.

5. Take a screenshot of [the dashboard](https://leetkob.judge-labs.workers.dev/#/ops/metrics) with the open alert. Open the receipt ID from the alert row to show its trace.

## Resolve

1. Start every worker that you stopped. The delayed submission gets its verdict but still counts as a miss.

   ```sh
   sudo systemctl start leetkob-worker
   ```

2. Wait until the missed submission leaves the cohort, 16 minutes after it was accepted. Then submit one more echo program as the same student and wait three minutes.
3. Save `/ops/alerts` again as `alert-resolved.json` and the matching `slo.resolved` log line. The same alert now has `resolvedAt`.

## Record

Commit only the two JSON responses, the log lines and the screenshot under `docs/evidence/pa5-slo-alert/`. Check that they contain no access code, password or cookie first. Link them from the observability section of [PA5.md](../../PA5.md) and in [AI-LOG.md](../../AI-LOG.md). If the alert does not fire, record what you observed instead of a claim.
