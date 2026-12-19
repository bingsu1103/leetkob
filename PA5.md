# LeeTKOB · PA#5 release guide

**Integration in progress.** The [existing HTTPS host](https://leetkob.18-143-117-147.sslip.io/) returned 200 for [health](https://leetkob.18-143-117-147.sslip.io/health) and 404 for [version](https://leetkob.18-143-117-147.sslip.io/version) before this rollout. The release is verified only when the command below passes against the published tag and all marking roles can sign in.

## Deploy and verify

The following is the target Linux host layout. Confirm the host paths and service names before rollout. Keep the API and worker on the same machine. Both service working directories must resolve to /srv/leetkob/current. Configure the service manager to run Node 22.19 or newer in the 22 series, using `npm start` and `npm run start:worker` respectively. Give the worker access to the Docker runtime. Terminate TLS at the reverse proxy and forward the whole site to 127.0.0.1:3000. Disable proxy caching for /version.

- Development uses shell configuration, the default local SQLite path and MODEL_OFF=1. CI uses workflow configuration and the CI secret store. For this layout configure systemd EnvironmentFile paths /etc/leetkob/api.conf for leetkob-api and /etc/leetkob/worker.conf for leetkob-worker. Keep both files root-only, outside Git and the sandbox. Verify the paths against the host before rollout.
- Set NODE_ENV=production, HOST=127.0.0.1, PORT=3000 and a private ACCESS_CODE_SECRET for the API. Disable JUDGE_DEMO. Set the same absolute persistent JUDGE_DB_PATH and MODEL_SPENDING_CAP_USD_PER_LAB for both services. Put provider settings and credentials only in the worker's secret store. Use a persistent OPS_REPORT_DIR for API reports. Follow the [model policy](README.md#model-data-and-cost-pa3-policy).
- Prepare a clean release directory on the host after publishing the tag. Build with dev dependencies available. Preserve the former sandbox image ID and release path for rollback. Drain submissions in maintenance mode and take a [verified SQLite backup](docs/operations/backup-and-restore.md) before starting either new process.

```sh
set -eu
cd /srv/leetkob
previous=$(readlink -f current)
previous_image=$(docker image inspect --format '{{.Id}}' leetkob-sandbox:pa3)
git clone --branch pa5 --single-branch https://github.com/bingsu1103/leetkob.git releases/pa5
cd releases/pa5
npm ci --include=dev
npm run build
test "$(cat dist/revision)" = "$(git rev-parse 'pa5^{commit}')"
docker build --tag leetkob-sandbox:pa5 sandbox
sudo systemctl stop leetkob-api leetkob-worker
docker tag leetkob-sandbox:pa5 leetkob-sandbox:pa3
ln -s "$PWD" /srv/leetkob/current.next
mv -Tf /srv/leetkob/current.next /srv/leetkob/current
sudo systemctl start leetkob-api leetkob-worker
curl -fsS --retry 8 --retry-connrefused --retry-delay 2 --max-time 3 http://127.0.0.1:3000/health
node scripts/verify-release.mjs https://leetkob.18-143-117-147.sslip.io pa5
```

Keep the previous path and image ID in the release record. Verify the worker heartbeat. Sign in separately as the marking admin, TA and two distinct students. Confirm class access for the TA and both students, submit a synthetic solution and check that the other student cannot access its private data. Verify dashboard access in a separate read-only session. The current /ops/overview and /ops/events require admin privileges, so they cannot serve as the read-only account. Send marking access privately to Nhật Đạt for the ZIP only. Check the receipt, final result and trace before reopening traffic. Keep pa5 live through 30 December 2026 at 22:00 ICT. A different revision during marking fails the release check.

## Roll back

Close writes, stop both units and preserve the current SQLite database. Confirm schema compatibility with the previous release on a copy. If incompatible, follow the backup runbook to restore into a new path, reconcile subsequent writes and point both units to the verified database before starting. Use the saved values from deployment.

```sh
set -eu
sudo systemctl stop leetkob-api leetkob-worker
docker tag "$previous_image" leetkob-sandbox:pa3
ln -s "$previous" /srv/leetkob/rollback.next
mv -Tf /srv/leetkob/rollback.next /srv/leetkob/current
sudo systemctl start leetkob-api leetkob-worker
curl -fsS --retry 8 --retry-connrefused --retry-delay 2 --max-time 3 http://127.0.0.1:3000/health
curl -fsS https://leetkob.18-143-117-147.sslip.io/health
```

Compare the version with the previous SHA if supported. On a legacy release verify the running process directories and Git revision. Check login, worker heartbeat and a synthetic verdict again. A rollback to a pre-PA5 release is an incident during marking.

## Walkthrough and FAQ

Follow the [six-step acceptance plan](docs/PA5-PLAN.md). Confirm the product owners' FAQ entries on pre-publication visibility and reopening before sign-off. No official FAQ links or post-tag video have been supplied yet. Reserve a stable recording link before tagging, then record the public deployment continuously for at most ten minutes after tagging.

## Operations and load

The existing operations API includes [/ops/overview](https://leetkob.18-143-117-147.sslip.io/ops/overview) and trace lookup at `/ops/events?traceId=…`. Read-only marking access and dashboard coverage still need verification.

Proposed SLO for implementation by Nhật Đạt: at least 95% of accepted submissions reach a stored judge verdict within 60 seconds. Every minute evaluate submissions accepted between 16 minutes and 1 minute ago. Include missing verdicts as misses. Alert below 95% for a nonempty cohort, retain the timestamp, counts and linked trace IDs, and resolve on recovery. Treat an empty cohort as no data. No firing is claimed yet.

Bảo An owns the container command, load/RESULT.md and dashboard capture. The [earlier local drill](docs/operations/load-test.md) used a different setup. The official run requires 80 separate students, sandbox enforcement and public HTTPS.

## Incident

[CI rehearsal, 1 December 2026](docs/postmortem/2026-12-01-semantic-recall.md) · [regression check](test/semantic-recall.test.ts)
