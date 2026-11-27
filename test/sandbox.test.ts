import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./helpers/app.js";
import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import type { JudgeSubmission } from "../backend/src/judging/application/submission-judge.port.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

const sandbox = describe.runIf(process.env.JUDGE_SANDBOX_TEST === "1");
const dockerArgs = process.env.JUDGE_DOCKER_HOST
  ? ["--host", process.env.JUDGE_DOCKER_HOST]
  : [];

function readFixture(name: string): string {
  return readFileSync(
    new URL(`./fixtures/sandbox/${name}.cpp`, import.meta.url),
    "utf8",
  );
}

function dockerTime(): string {
  return execFileSync(
    "docker",
    [...dockerArgs, "info", "--format", "{{.SystemTime}}"],
    {
      encoding: "utf8",
      timeout: 5_000,
    },
  ).trim();
}

afterEach(() => vi.unstubAllEnvs());

sandbox("Docker isolation for C++17 submissions", () => {
  let judgeInDocker: JudgeSubmission;

  beforeAll(async () => {
    ({ judgeInDocker } = await import(
      "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
    ));
  });

  it.each([
    ["network", "network blocked\n", "AC"],
    ["cpu", "CPU limit reached\n", "AC"],
    ["memory", "", "MLE"],
    ["processes", "process limit reached\n", "AC"],
    ["output", "", "RE"],
    ["user", "non-root confirmed\n", "AC"],
    ["mounts", "no external mounts\n", "AC"],
  ])(
    "enforces the %s boundary",
    async (fixture, expectedOutput, verdict) => {
      await expect(
        judgeInDocker(readFixture(fixture), [{ input: "", expectedOutput }]),
      ).resolves.toEqual({
        verdict,
        tests: [{ verdict }],
      });
    },
    30_000,
  );

  it("kills and removes the sleeping container at the wall-clock limit", async () => {
    const since = dockerTime();
    await expect(
      judgeInDocker(readFixture("wall"), [{ input: "", expectedOutput: "" }]),
    ).resolves.toEqual({
      verdict: "TLE",
      tests: [{ verdict: "TLE" }],
    });

    const until = dockerTime();
    const events = execFileSync(
      "docker",
      [
        ...dockerArgs,
        "events",
        "--since",
        since,
        "--until",
        until,
        "--filter",
        "label=leetkob.sandbox=pa3",
        "--filter",
        "label=leetkob.phase=run",
        "--format",
        '{{.Action}} {{.Actor.ID}} {{index .Actor.Attributes "signal"}}',
      ],
      { encoding: "utf8", timeout: 5_000 },
    );
    const entries = events
      .trim()
      .split("\n")
      .map((entry) => entry.split(" "));
    const killed = entries.find(
      ([action, , signal]) => action === "kill" && signal === "9",
    );
    expect(killed).toBeDefined();
    expect(
      entries.some(
        ([action, id]) => action === "destroy" && id === killed?.[1],
      ),
    ).toBe(true);
  }, 30_000);

  it("excludes secrets at compile time and runtime", async () => {
    const directory = mkdtempSync(join(tmpdir(), "leetkob-canary-"));
    try {
      writeFileSync(
        join(directory, "leetkob-secret-canary.h"),
        'const char* key = "leetkob-fake-secret";',
      );
      vi.stubEnv("MODEL_API_KEY", "leetkob-fake-secret");
      vi.stubEnv("HTTP_PROXY", "http://leetkob-fake-secret.invalid");
      vi.stubEnv("CPATH", directory);
      writeFileSync(
        join(directory, "config.json"),
        JSON.stringify({
          proxies: {
            default: { httpProxy: "http://leetkob-fake-secret.invalid" },
          },
        }),
      );
      vi.stubEnv("DOCKER_CONFIG", directory);

      await expect(
        judgeInDocker(readFixture("secrets"), [
          { input: "", expectedOutput: "secrets absent\n" },
        ]),
      ).resolves.toEqual({
        verdict: "AC",
        tests: [{ verdict: "AC" }],
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("compiles and runs separately against each hidden input", async () => {
    const source = `
      #include <fstream>
      #include <iostream>
      int main() {
        if (std::ifstream("marker")) return 1;
        std::ofstream("marker") << "run";
        int n;
        std::cin >> n;
        std::cout << n * 2 << '\\n';
      }
    `;
    await expect(
      judgeInDocker(source, [
        { input: "3\n", expectedOutput: "6\n" },
        { input: "4\n", expectedOutput: "9\n" },
      ]),
    ).resolves.toEqual({
      verdict: "WA",
      tests: [{ verdict: "AC" }, { verdict: "WA" }],
    });
  }, 30_000);

  it("reports compile errors and nonzero exit as distinct verdicts", async () => {
    const cases = [{ input: "", expectedOutput: "" }];
    await expect(judgeInDocker("int main( {", cases)).resolves.toEqual({
      verdict: "CE",
      tests: [],
    });
    await expect(
      judgeInDocker("int main() { return 7; }", cases),
    ).resolves.toEqual({
      verdict: "RE",
      tests: [{ verdict: "RE" }],
    });
  }, 30_000);

  it("reports TLE when CPU exhaustion terminates the submission", async () => {
    const source = 'int main(){ for (;;) asm volatile(""); }';
    await expect(
      judgeInDocker(source, [{ input: "", expectedOutput: "" }]),
    ).resolves.toEqual({
      verdict: "TLE",
      tests: [{ verdict: "TLE" }],
    });
  }, 30_000);

  it("fails closed when the Docker endpoint is unavailable", async () => {
    const directory = mkdtempSync(join(tmpdir(), "leetkob-no-daemon-"));
    try {
      vi.stubEnv(
        "JUDGE_DOCKER_HOST",
        `unix://${join(directory, "missing.sock")}`,
      );
      await expect(
        judgeInDocker("int main(){}", [{ input: "", expectedOutput: "" }]),
      ).rejects.toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 15_000);

  it("stores one result when the separate worker is stopped for submission and started again", async () => {
    const directory = mkdtempSync(join(tmpdir(), "leetkob-worker-"));
    const filename = join(directory, "submissions.sqlite");
    const queue = new SqliteSubmissionQueue(filename);
    const store = new InMemoryLabRepository([
      {
        id: "demo",
        classId: "demo-class",
        title: "Demo",
        deadline: new Date("2099-01-01T00:00:00Z"),
        pendingReviewCount: 0,
        publishedAt: null,
        publishedBy: null,
        tests: [{ input: "", expectedOutput: "" }],
      },
    ]);
    store.enrollStudent("demo-student", "demo-class");
    const app = buildApp({ store, queue });
    const headers = { authorization: "Bearer student:demo-student" };
    let worker: ReturnType<typeof startWorker> | undefined;

    function startWorker() {
      return spawn(
        process.execPath,
        ["--import", "tsx", "backend/src/bootstrap/judge-worker.bootstrap.ts"],
        {
          env: {
            PATH: process.env.PATH,
            JUDGE_DB_PATH: filename,
            JUDGE_DOCKER_HOST: process.env.JUDGE_DOCKER_HOST,
            MODEL_OFF: "1",
          },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
    }

    async function stopWorker() {
      if (
        worker !== undefined &&
        worker.exitCode === null &&
        worker.signalCode === null
      ) {
        const exited = once(worker, "exit");
        worker.kill("SIGTERM");
        await exited;
      }
    }

    try {
      worker = startWorker();
      await once(worker.stdout, "data", { signal: AbortSignal.timeout(4000) });
      await stopWorker();

      const response = await app.inject({
        method: "POST",
        url: "/labs/demo/submissions",
        headers: { ...headers, "idempotency-key": "offline" },
        payload: { source: "int main(){}" },
      });
      expect(response.statusCode).toBe(202);
      const { id } = response.json<{ id: string }>();
      const status = () => app.inject({ url: `/submissions/${id}`, headers });
      expect((await status()).json()).toEqual({ id, status: "queued" });

      worker = startWorker();
      await vi.waitFor(
        async () => {
          expect((await status()).json()).toEqual({
            id,
            status: "judged",
            result: { verdict: "AC", tests: [{ verdict: "AC" }] },
          });
        },
        { timeout: 20_000, interval: 100 },
      );
      await stopWorker();
      expect(queue.claim(Date.now() + 60_000, 100)).toBeUndefined();
    } finally {
      await stopWorker();
      await app.close();
      queue.close();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 30_000);
});
