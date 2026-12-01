# Local recovery drill, 2026-12-01

The drill used synthetic classes, accounts and C++ sources in disposable SQLite
databases. The reference host was an Apple M2 with 8 GiB RAM and Node 22.23.5.
Checker model calls were disabled. All services and records belonged to the
local test fixtures.

## Worker interruption

The load fixture accepted 80 submissions. It stopped the first worker after
one queue claim, started a replacement and waited for the 60-second lease to
expire. The replacement reclaimed that receipt once. The final database and
student HTTP reads showed 80 distinct receipts and 80 final `AC` results. The
receipt p95 was 52 ms. [Run configuration and comparison](load-test.md)

## API and delivery restart

The integration test publishes a grade of 7, accepts a synthetic appeal and
reopens the API against the same database. The student can read the original
receipt and its `AC` result, both grade revisions, the appeal ID and the grade
of 10. The publication and appeal notifications appear once on consecutive
reads. The delivery rollback test interrupts fan-out inside its transaction,
reopens SQLite and delivers once on retry.

## Backup and restore

The restore suite checks a private snapshot taken with committed and
uncommitted WAL changes. The restored copy retains the original submission
ordering, grade history and classroom counts, including an empty class. The
tests cover digest and integrity failures and reject overwriting an existing
destination. The suite exercised the native backup API on Node 22.23.5 and the
SQLite CLI fallback on Node 22.12.0.

These fixtures exercise process recovery and persistence. Pilot RPO and RTO
values, their owners and an environment-specific restore timing remain to be
recorded before operating a pilot. [Backup and restore runbook](backup-and-restore.md)
