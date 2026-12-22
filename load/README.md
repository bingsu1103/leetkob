# PA5 submission load

## Operator preparation

Use Node 22.22 and the application's installed dependencies. Prepare a **dedicated** cohort on the target host before marking. For an existing judge database, confirm its absolute path, stop writes and take a [verified backup](../docs/operations/backup-and-restore.md) first. Run as the service owner. The output directory must be private and outside Git.

```sh
umask 077
private_dir=$(mktemp -d)
node --import tsx scripts/prepare-pa5-load.mjs \
  --db /absolute/path/to/judge.sqlite --out "$private_dir/students.json"
```

This creates a fresh term, class, 80 activated synthetic students and one open integer echo lab with a call ban and a semantic constraint. The lab closes after 180 days. No TA or admin credentials are generated. Each invocation creates a new cohort. An existing output file is refused. A setup failure can leave partial database rows. Restore the maintenance backup before retrying on a shared instance. Restart both services and confirm the worker is ready. Reserve a separate unused cohort for marking to avoid per-student attempt limits.

Keep the generated file private. It contains a lab ID and exactly 80 username/password pairs in `{labId, students: [{username, password}, …]}` format. Hand it to the authorized operator privately. Never attach it to the run report, put it in Git, bake it into the image or pass passwords on the command line.

## Run from a separate machine

The HTTP client uses the origin and stdin only. The following commands assume the private file is already available on that machine. Confirm authorization, deployed SHA, lab budget and dashboard access before sending traffic. Keep the full sandbox active.

```sh
docker build --tag leetkob-load:pa5 load
docker run --rm -i --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  leetkob-load:pa5 https://leetkob.judge-labs.workers.dev \
  < "$private_dir/students.json" > run.json
```

The Docker client multiplexes HTTPS requests over HTTP/2. Each group of 20 logins uses four batches of five. All 80 initial POSTs reserve 100 ms slots before polling begins. Polls share the same pacing, so observed latency includes polling delay, up to roughly eight seconds per round at peak plus transport.

Allow at least three minutes before the burst. The service permits 20 logins per minute per IP. The client checks /version, logs in in four batches, checks distinct student identities and sends a single echo program per student. It refuses redirects and uses a separate session per student. A fresh invocation uses new keys. A 429 on submission keeps the same key and payload within the ten-second window, up to five attempts. Polling ends after 15 minutes from the start of the burst. Requests time out after at most 15 seconds.

Exit 0 requires all 80 echo programs to reach AC with distinct receipts and no errors except recovered throttling. Exit 1 records an unsuccessful run. Exit 2 indicates invalid input or an aborted command. A null commit is local evidence only. Compare the reported SHA against the deployed release independently. Use the [measurement rules](RESULT.md) before claiming a pass.

## Offline checks

```sh
node --test load/*.test.mjs
npm run test:backend -- test/prepare-pa5-load.test.ts test/pa5-product.test.ts
```

For a local exercise run the built API and worker with the same disposable JUDGE_DB_PATH, MODEL_OFF=1 and the sandbox image from the project README. Use `node load/cli.mjs http://127.0.0.1:3000 < "$private_dir/students.json"` on the host. Loopback HTTP is for local tests only.

## Compare worker capacity locally

First drain the queue with a single worker. To test whether queue wait dominates, repeat the same request mix with two independent worker processes on the same host and SQLite database. Keep the lease, limits and sandbox image unchanged. In each of two terminals run the command below against the same disposable database as the local API.

```sh
MODEL_OFF=1 JUDGE_DB_PATH=/absolute/path/to/judge.sqlite npm run start:worker
```

Wait for both heartbeats, repeat the client command once, and compare per-run receipt IDs against completion events. Stop the second process with Ctrl-C after the queue drains. Compare p95 and drain time alongside 5xx, retries and verdicts. This experiment does not change the deployed worker count. Verify host capacity and model budget before considering the same setting on a shared instance.
