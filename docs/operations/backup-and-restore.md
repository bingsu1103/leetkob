# Judge database backup and restore

The API and judge worker share one SQLite database. The live database may have
committed records in its write-ahead log (WAL). Take backups through SQLite so
the snapshot includes those commits and preserves submission ordering. The
backup command uses the built-in SQLite backup API on Node.js 22.16 or later.
On earlier supported Node 22 releases it uses the system `sqlite3` CLI backup
command. Node.js 22.12 needs `NODE_OPTIONS=--experimental-sqlite` for SQLite.
[Node.js SQLite backup API](https://nodejs.org/download/release/v22.23.3/docs/api/sqlite.html#sqlitebackup-sourcedb-destination-options)

## Schedule and verify backups

Before the pilot, the service owner records the recovery point objective (RPO),
recovery time objective (RTO), backup and verification cadence, retention,
storage location, and on-call owner. Choose a backup cadence that meets the
approved RPO even when a scheduled run is missed or fails. Run a verified backup
before a database migration. Schedule a repeated restore drill and measure it
against the approved RTO.

Run the commands from the repository as the authorized service operator. Use the
SQLite file configured for the API and worker and an existing private storage
parent outside the working tree. Give each backup a new directory and each
verification a new report file.

```sh
npm run ops:backup -- --source "$JUDGE_DB_PATH" --out-dir "$LEETKOB_BACKUP_DIR"
npm run ops:verify-restore -- --backup-dir "$LEETKOB_BACKUP_DIR" --out "$LEETKOB_RECOVERY_REPORT"
```

The backup directory has mode `0700`. `judge.sqlite` and `manifest.json` have
mode `0600`. The manifest records the UTC backup start time, SQLite
`PRAGMA user_version`, and a SHA-256 digest of the standalone snapshot. A backup
is ready for verification when the backup command exits successfully and both
files are present. Configure the scheduler to flag nonzero exits, missed runs,
and backups or verifications older than the owner's thresholds. A failed run
may leave a partial directory if the process is terminated. Keep it out of the
verified inventory and use a new directory on retry.

Retain the snapshot and manifest together in approved access-controlled,
encrypted storage. Treat the snapshot as student data. Restrict access to
authorized operators, keep it out of Git and shared artifacts, and apply the
owner's retention and disposal policy. Compare a retrieved backup with its
manifest before using it. Protect the manifest alongside the snapshot because
SHA-256 detects changes against a trusted digest.

Verification checks the digest before opening a fresh copy in the OS temporary
directory, then checks SQLite integrity and the migration version. It removes
the temporary copy and emits a JSON report with the backup and check times,
integrity result, migration version, and aggregate row counts for classes,
submissions, grade revisions, and appeals. Legacy schemas lacking grades or
appeals report `null` for those checks. Use a private temporary filesystem with
enough free space for a database copy. A failed verification exits nonzero and
provides an error on stderr. Treat any older successful report as a separate
verification associated with its own backup time.

## Recover onto a new database

1. Record incident start, affected services, last trusted receipt time, and
   the recovery objective. Stop API writes, workers, and the notifier if
   deployed. Preserve the affected database and its sidecars together in the
   restricted incident location.
2. Select the newest trusted backup compatible with the application version.
   Run restore verification and record the report. Check the backup's age
   against the approved RPO, the migration version against the intended release,
   and the aggregate counts against the independently recorded checkpoint.
   Reconcile receipts, published revisions, and appeal decisions created after
   the snapshot using authorized records. Record any unresolved loss before
   reopening service.
3. Create a new private directory on the database host and copy the verified
   snapshot to a fresh `judge.sqlite` with mode `0600`. Keep the original source,
   original sidecars, and backup separate from this file. Compare the digest of
   the fresh file with the verified manifest before starting the application.
   Point the API, workers, and notifier at the same new `JUDGE_DB_PATH`.
4. Start the compatible release with traffic held. Check the startup
   migrations, receipt replay, published grade revisions, appeal decisions, and
   notifier state against trusted records. Confirm a reclaimed job can commit a
   single verdict and that replay does not duplicate notifications.
5. After the incident owner approves the checks, reopen traffic and record the
   recovery time against the RTO. If validation fails, stop the processes, keep
   the evidence, and repeat from a trusted backup and compatible release. Review
   writes received since reopening before switching databases again.

## Run a synthetic restart drill

1. In authorized staging, use a synthetic class, student, lab, and submission.
   Disable real model calls and record the test receipt and idempotency key in
   the restricted drill notes.
2. Interrupt the judge worker after the receipt has been issued and a job is
   claimed, before it commits a verdict. Restart the API and replay the same
   submission. Confirm the receipt is unchanged. Restart the worker, allow the
   lease to expire, and confirm one committed verdict.
3. Interrupt the notifier during a synthetic delivery and restart it. Confirm
   the resulting inbox has one notification. Recheck the published grade and
   revision history after both restarts.
4. Snapshot the staging database and verify its isolated restore. Compare the
   result to the expected class, receipt, grade revision, appeal, and
   notification outcomes. Document timing, evidence, and follow-up work in the
   [incident template](incident-template.md).
