import { execFile, fork } from "node:child_process";
import console from "node:console";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { parseArgs, promisify } from "node:util";

import {
  parseLoopbackOrigin,
  runSubmissionLoad,
  waitForPoll,
} from "./load-submissions-report.mjs";

const { AbortSignal } = globalThis;
const execute = promisify(execFile);
const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const sandboxImage = "leetkob-sandbox:pa3";
const dockerHost = "unix:///var/run/docker.sock";
const leaseMs = 60_000;
const labId = "load-echo";
const classId = "load-fixture";
const students = Array.from(
  { length: 80 },
  (_, index) => `fixture-student-${index + 1}`,
);

function instrument(db) {
  // Each timing observation commits with the corresponding queue update.
  const timestamp = "CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER)";
  db.exec(`
    CREATE TABLE load_measurements (
      id TEXT PRIMARY KEY NOT NULL,
      enqueued_at INTEGER NOT NULL,
      first_claim_at INTEGER,
      last_claim_at INTEGER,
      completed_at INTEGER,
      claims INTEGER NOT NULL DEFAULT 0,
      completions INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TRIGGER load_enqueue AFTER INSERT ON submissions BEGIN
      INSERT INTO load_measurements (id, enqueued_at) VALUES (new.id, ${timestamp});
    END;
    CREATE TRIGGER load_claim AFTER UPDATE OF claim_token ON submissions
      WHEN new.claim_token IS NOT NULL AND new.claim_token IS NOT old.claim_token BEGIN
      UPDATE load_measurements
      SET first_claim_at = COALESCE(first_claim_at, new.claimed_at),
        last_claim_at = new.claimed_at, claims = claims + 1
      WHERE id = new.id;
    END;
    CREATE TRIGGER load_complete AFTER UPDATE OF result ON submissions
      WHEN new.result IS NOT NULL BEGIN
      UPDATE load_measurements
      SET completed_at = ${timestamp}, completions = completions + 1
      WHERE id = new.id;
    END;
  `);
}

async function fixtureApi({ dbPath, host, port }, signal) {
  const [
    { createHttpApi },
    { SqliteLabRepository },
    { SqliteSubmissionQueue },
  ] = await Promise.all([
    import("../dist/bootstrap/http-api.factory.js"),
    import("../dist/labs/infrastructure/sqlite-lab.repository.js"),
    import(
      "../dist/submissions/infrastructure/sqlite-submission-queue.adapter.js"
    ),
  ]);
  const store = new SqliteLabRepository(dbPath);
  const queue = new SqliteSubmissionQueue(dbPath);
  const database = new DatabaseSync(dbPath);
  try {
    instrument(database);
  } finally {
    database.close();
  }
  store.seedLab({
    id: labId,
    classId,
    title: "Synthetic load test",
    deadline: new Date(Date.now() + 60 * 60_000),
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
    tests: [{ input: "42\n", expectedOutput: "42\n" }],
  });
  for (const student of students) store.enrollStudent(student, classId);
  const app = await createHttpApi({ store, queue, reviews: queue.reviews });
  try {
    await app.listen(port, host);
    if (!signal.aborted) {
      process.send(app.getHttpServer().address().port);
      await once(signal, "abort");
    }
  } finally {
    await app.close();
    queue.close();
    store.close();
  }
}

async function fixtureWorker({ dbPath, holdClaim }, signal) {
  const [
    { judgeNextSubmission },
    { judgeInDocker },
    { SqliteSubmissionQueue },
  ] = await Promise.all([
    import("../dist/judging/application/judge-next-submission.use-case.js"),
    import("../dist/judging/infrastructure/docker-cpp-sandbox.adapter.js"),
    import(
      "../dist/submissions/infrastructure/sqlite-submission-queue.adapter.js"
    ),
  ]);
  const queue = new SqliteSubmissionQueue(dbPath);
  try {
    process.send(true);
    while (!signal.aborted) {
      try {
        const judge = holdClaim
          ? // Hold the actual lease while the supervisor stops this process, before running C++.
            () =>
              once(signal, "abort").then(() => {
                throw new Error("Fixture worker stopped");
              })
          : judgeInDocker;
        if (await judgeNextSubmission(queue, judge)) continue;
      } catch {
        if (!signal.aborted)
          console.warn(
            "Fixture judge attempt failed and remains eligible for retry.",
          );
      }
      await waitForPoll(250, signal);
    }
  } finally {
    queue.close();
  }
}

async function runChild(role) {
  const stop = new globalThis.AbortController();
  const stopOnSignal = () => stop.abort();
  process.once("SIGTERM", stopOnSignal);
  process.once("disconnect", stopOnSignal);
  const [options] = await once(process, "message", { signal: stop.signal });
  await (role === "fixture-api" ? fixtureApi : fixtureWorker)(
    options,
    stop.signal,
  );
  if (process.connected) process.disconnect();
}

function startChild(role, config, children, signal) {
  const child = fork(fileURLToPath(import.meta.url), [role], {
    cwd: repoRoot,
    env: { PATH: process.env.PATH, MODEL_OFF: "1" },
    execArgv: [],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const closed = new Promise((done) => child.once("close", done));
  // Observe spawn failures even when the deadline has canceled the readiness wait.
  child.on("error", () => {});
  children.push({ child, closed });
  const ready = Promise.race([
    once(child, "message", { signal }).then(([value]) => value),
    closed.then(() => {
      throw new Error(`The ${role} process exited before becoming ready.`);
    }),
  ]);
  child.send(config, (error) => {
    if (error) child.kill();
  });
  return ready;
}

async function stopChild({ child, closed }, force = false) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill(force ? "SIGKILL" : "SIGTERM");
  if (force) {
    await closed;
    return;
  }
  if (
    !(await Promise.race([
      closed.then(() => true),
      delay(15_000, false, { ref: false }),
    ]))
  ) {
    child.kill("SIGKILL");
    await closed;
  }
}

async function environmentMetadata(directory, restartWorker, signal) {
  const options = {
    cwd: repoRoot,
    env: { PATH: process.env.PATH },
    signal,
    timeout: 10_000,
  };
  const [head, status, sandbox] = await Promise.all([
    execute("git", ["rev-parse", "HEAD"], options),
    execute("git", ["status", "--porcelain"], options),
    execute(
      "docker",
      [
        "--config",
        directory,
        "--host",
        dockerHost,
        "image",
        "inspect",
        "--format",
        "{{.Id}}",
        sandboxImage,
      ],
      options,
    ),
  ]);
  const processors = cpus();
  return {
    commit: head.stdout.trim(),
    environment: {
      observedAt: new Date().toISOString(),
      workingTreeDirty: status.stdout.length > 0,
      platform: platform(),
      osRelease: release(),
      architecture: arch(),
      node: process.version,
      cpu: processors[0]?.model ?? null,
      cpuCount: processors.length,
      memoryBytes: totalmem(),
      sandboxImage,
      sandboxImageId: sandbox.stdout.trim(),
      workerCount: 1,
      leaseMs,
      modelOff: true,
      restartWorker,
    },
  };
}

async function runFixture(directory, target, restartWorker, signal) {
  const children = [];
  const dbPath = join(directory, "judge.sqlite");
  const metadata = await environmentMetadata(directory, restartWorker, signal);
  let database;
  try {
    const port = await startChild(
      "fixture-api",
      { ...target, dbPath },
      children,
      signal,
    );
    const host = target.host === "::1" ? "[::1]" : target.host;
    const baseUrl = `http://${host}:${port}`;
    database = new DatabaseSync(dbPath, { readOnly: true });
    const measurements = database.prepare(`
      SELECT id, enqueued_at AS enqueuedAt, first_claim_at AS firstClaimAt,
        last_claim_at AS lastClaimAt, completed_at AS completedAt, claims, completions
      FROM load_measurements
    `);
    const readTelemetry = () => measurements.all();
    await startChild(
      "fixture-worker",
      { dbPath, holdClaim: restartWorker },
      children,
      signal,
    );

    async function restartAfterClaim() {
      if (!restartWorker) return undefined;
      while (!signal.aborted) {
        const held = readTelemetry().find(({ claims }) => claims === 1);
        if (held) {
          await stopChild(children[1], true);
          if (!signal.aborted) {
            await startChild(
              "fixture-worker",
              { dbPath, holdClaim: false },
              children,
              signal,
            );
            return held.id;
          }
        }
        await waitForPoll(25, signal);
      }
      return undefined;
    }

    const [report, restartedId] = await Promise.all([
      runSubmissionLoad({
        ...metadata,
        baseUrl,
        labId,
        students,
        signal,
        readTelemetry,
      }),
      restartAfterClaim(),
    ]);
    if (restartWorker) {
      const recovered = readTelemetry().some(
        ({ id, claims, completions }) =>
          id === restartedId && claims >= 2 && completions === 1,
      );
      report.passed &&= recovered;
    }
    return report;
  } finally {
    database?.close();
    await Promise.all(children.map((child) => stopChild(child)));
  }
}

async function runCli() {
  const { values } = parseArgs({
    options: {
      "base-url": { type: "string", default: "http://127.0.0.1:0" },
      deadline: { type: "string", default: "300000" },
      out: { type: "string" },
      "restart-worker": { type: "boolean", default: false },
    },
  });
  const target = parseLoopbackOrigin(values["base-url"]);
  const deadline = Number(values.deadline);
  if (
    !/^\d+$/.test(values.deadline) ||
    deadline < 1_000 ||
    deadline > 900_000
  ) {
    throw new Error(
      "--deadline must be a whole number of milliseconds between 1000 and 900000.",
    );
  }
  if (!values.out) throw new Error("--out must name a new JSON report file.");
  const directory = await mkdtemp(join(tmpdir(), "leetkob-submission-load-"));
  const stop = new globalThis.AbortController();
  const stopOnSignal = () => stop.abort();
  process.once("SIGINT", stopOnSignal);
  process.once("SIGTERM", stopOnSignal);
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(deadline)]);
  try {
    const report = await runFixture(
      directory,
      target,
      values["restart-worker"],
      signal,
    );
    await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    console.info(
      `Accepted ${report.accepted}/${report.attempted}, distinct ${report.distinctReceipts}, judged ${report.completed}.`,
    );
    if (!report.passed) process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stopOnSignal);
    process.removeListener("SIGTERM", stopOnSignal);
    await rm(directory, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const role = process.argv[2];
    if (process.send && (role === "fixture-api" || role === "fixture-worker")) {
      await runChild(role);
    } else {
      await runCli();
    }
  } catch (error) {
    console.error(error.message);
    if (process.connected) process.disconnect();
    process.exitCode = 1;
  }
}
