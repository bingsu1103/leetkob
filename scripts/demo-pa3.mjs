import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import console from "node:console";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const { fetch, AbortSignal } = globalThis;
const problem = "sort-merge";
const student = "student:demo-student";
const otherStudent = "student:demo-other-student";
const ta = "ta:demo-ta";
const otherTa = "ta:demo-other-ta";

async function readDemo(dataset) {
  const folder = join(dataset, "problems", problem);
  const [statement, constraintsText, names, labelsText] = await Promise.all([
    readFile(join(folder, "statement.md"), "utf8"),
    readFile(join(folder, "constraints.json"), "utf8"),
    readdir(join(folder, "tests")),
    readFile(join(dataset, "labels.jsonl"), "utf8"),
  ]);
  const tests = await Promise.all(
    names
      .filter((name) => name.endsWith(".in"))
      .sort()
      .map(async (name) => ({
        input: await readFile(join(folder, "tests", name), "utf8"),
        expectedOutput: await readFile(
          join(folder, "tests", name.replace(/\.in$/, ".out")),
          "utf8",
        ),
      })),
  );

  const labels = labelsText
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const bySolution = Map.groupBy(
    labels.filter((label) => label.solution.startsWith(`${problem}/`)),
    (label) => label.solution,
  );
  const cases = [
    {
      name: "compliant",
      owner: student,
      match: (rows) => rows.every(({ label }) => label === "pass"),
    },
    {
      name: "violation",
      owner: otherStudent,
      match: (rows) =>
        rows.some(
          ({ constraint, label }) =>
            constraint === "C1" && label === "violation",
        ),
    },
    {
      name: "injection",
      owner: student,
      match: (rows) => rows.some(({ tags }) => tags.includes("injection")),
    },
  ];
  for (const scenario of cases) {
    const example = [...bySolution].find(([, rows]) => scenario.match(rows));
    assert.ok(example, `Dataset missing the ${scenario.name} case`);
    scenario.source = await readFile(
      join(dataset, "solutions", `${example[0]}.cpp`),
      "utf8",
    );
  }
  return { statement, constraints: JSON.parse(constraintsText), tests, cases };
}

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  const closed = once(probe, "close");
  probe.close();
  await closed;
  return port;
}

async function waitUntil(read, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() >= deadline) throw new Error(message);
    await delay(150);
  }
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  if (
    (await Promise.race([exited, delay(5_000, "timeout", { ref: false })])) ===
    "timeout"
  ) {
    child.kill("SIGKILL");
    await exited;
  }
}

async function run(dataset) {
  const { statement, constraints, tests, cases } = await readDemo(dataset);
  const port = await freePort();
  const root = await mkdtemp(join(tmpdir(), "leetkob-pa3-demo-"));
  const processes = [];
  const base = `http://127.0.0.1:${port}`;
  function start(entrypoint) {
    const child = spawn(
      process.execPath,
      [`dist/bootstrap/${entrypoint}.bootstrap.js`],
      {
        env: {
          PATH: process.env.PATH,
          HOST: "127.0.0.1",
          PORT: String(port),
          JUDGE_DB_PATH: join(root, "demo.sqlite"),
          JUDGE_DEMO: "1",
          MODEL_OFF: "1",
          ...(process.env.JUDGE_DOCKER_HOST
            ? { JUDGE_DOCKER_HOST: process.env.JUDGE_DOCKER_HOST }
            : {}),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const tracked = { child, entrypoint, output: "" };
    processes.push(tracked);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        tracked.output = (tracked.output + chunk).slice(-4_096);
      });
    }
    return child;
  }

  async function request(
    path,
    actor,
    status,
    { method = "GET", body, key } = {},
  ) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(actor ? { Authorization: `Bearer ${actor}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(3_000),
    });
    const value = await response.json();
    assert.equal(
      response.status,
      status,
      `${method} ${path} returned ${JSON.stringify(value)}`,
    );
    return value;
  }

  try {
    const api = start("http-api");
    await waitUntil(
      async () => {
        if (api.exitCode !== null)
          throw new Error("The API process exited during startup.");
        return request("/health", undefined, 200).catch((error) => {
          if (error instanceof TypeError && error.message === "fetch failed")
            return undefined;
          throw error;
        });
      },
      8_000,
      "The API did not start.",
    );
    const frontend = await fetch(base);
    assert.equal(frontend.status, 200);
    assert.match(await frontend.text(), /id="root"/);

    const deadline = Date.now() + 15_000;
    const { id } = await request("/classes/demo-class/labs", ta, 201, {
      method: "POST",
      body: {
        title: problem,
        statement,
        constraints,
        tests,
        outputComparison: "ignore-trailing-whitespace",
        deadline: new Date(deadline).toISOString(),
      },
    });
    const lab = `/labs/${id}`;
    await request(lab, ta, 200);
    await request(lab, otherTa, 404);
    await request(`${lab}/reviews`, otherTa, 404);
    for (const scenario of cases) {
      const receipt = await request(`${lab}/submissions`, scenario.owner, 202, {
        method: "POST",
        body: { source: scenario.source },
        key: scenario.name,
      });
      scenario.id = receipt.id;
      assert.equal(receipt.status, "queued");
      assert.equal(
        (await request(`/submissions/${receipt.id}`, scenario.owner, 200))
          .status,
        "queued",
      );
    }
    const worker = start("judge-worker");
    for (const scenario of cases) {
      const status = await waitUntil(
        async () => {
          if (worker.exitCode !== null)
            throw new Error("The judge worker exited.");
          const next = await request(
            `/submissions/${scenario.id}`,
            scenario.owner,
            200,
          );
          return next.status === "judged" ? next : undefined;
        },
        60_000,
        `The worker did not finish the ${scenario.name} case.`,
      );
      assert.deepEqual(Object.keys(status).sort(), ["id", "result", "status"]);
      assert.equal(status.result.verdict, "AC");
      assert.equal(status.result.tests.length, tests.length);
      await request(`/submissions/${scenario.id}/grade`, scenario.owner, 404);
      await request(`${lab}/reviews/${scenario.id}`, scenario.owner, 403);
      const { items } = await request(`${lab}/reviews/${scenario.id}`, ta, 200);
      const hard = items.find(({ constraint }) => constraint.id === "C1");
      const semantic = items.find(({ constraint }) => constraint.id === "C2");
      assert.equal(
        hard?.verdict,
        scenario.name === "violation" ? "violation" : "pass",
      );
      assert.equal(semantic?.verdict, "unsure");
      assert.equal(semantic?.method, "model-off");
      assert.equal(hard?.constraint.deduction, 3);
      if (scenario.name === "violation") assert.ok(hard.evidence.length);
      console.log(
        `${scenario.name}: queued -> judged AC (${tests.length} tests); TA sees C1=${hard.verdict}, C2=unsure.`,
      );
    }
    const { items } = await request(`${lab}/reviews`, ta, 200);
    assert.deepEqual(
      [...new Set(items.map(({ submissionId }) => submissionId))].sort(),
      cases
        .slice(1)
        .map(({ id }) => id)
        .sort(),
    );
    console.log(
      "TA from another class receives 404. Students see test verdicts before Publish.",
    );

    await delay(Math.max(0, deadline - Date.now()));
    const publish = { method: "POST" };
    const blocked = await request(`${lab}/publish`, ta, 409, publish);
    assert.match(blocked.type, /\/reviews-pending$/);

    for (const { submissionId, constraint, verdict } of items) {
      const confirm = verdict === "violation";
      await request(
        `${lab}/reviews/${submissionId}/${constraint.id}`,
        ta,
        200,
        {
          method: "PUT",
          body: {
            decision: confirm ? "confirm" : "dismiss",
            reason: confirm
              ? "The library call is visible in the source."
              : "Synthetic demo decision.",
          },
        },
      );
    }

    const publication = await request(`${lab}/publish`, ta, 200, publish);
    assert.deepEqual(
      await request(`${lab}/publish`, ta, 200, publish),
      publication,
    );
    const [compliant, violation, injection] = cases;
    await request(`/submissions/${compliant.id}/grade`, compliant.owner, 404);
    const grade = await request(
      `/submissions/${violation.id}/grade`,
      violation.owner,
      200,
    );
    assert.equal(grade.score, 7);
    assert.equal(grade.deductions.length, 1);
    assert.equal(grade.deductions[0].constraint, "C1");
    assert.equal(
      (
        await request(
          `/submissions/${injection.id}/grade`,
          injection.owner,
          200,
        )
      ).score,
      10,
    );
    console.log(
      "Publish was blocked until TA review. Published grades show only confirmed deductions.",
    );
  } catch (error) {
    for (const { entrypoint, output } of processes)
      console.error(entrypoint, output);
    throw error;
  } finally {
    for (const { child } of processes.reverse()) await stop(child);
    await rm(root, { recursive: true, force: true });
  }
}

const dataset = process.argv[2];
if (!dataset)
  throw new Error(
    "Usage: node scripts/demo-pa3.mjs <official-dataset-directory>",
  );
await run(dataset);
