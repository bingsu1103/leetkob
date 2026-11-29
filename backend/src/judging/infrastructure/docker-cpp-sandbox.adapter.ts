import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { CppFact } from "../../constraints/domain/ban-list.policy.js";
import type { JudgeSubmission } from "../application/submission-judge.port.js";
import { trimLineEnds } from "../domain/output-comparison.policy.js";
import { summarizeJudgeTests } from "../domain/judge-result.policy.js";
import type { JudgeCase, TestVerdict } from "../domain/judge.model.js";
import { parseCppFacts } from "./cpp-facts.parser.js";

const exec = promisify(execFile);
const IMAGE = "leetkob-sandbox:pa3";
const MIB = 1024 * 1024;
const COMPILE = { seconds: 10, bytes: 8 * MIB } as const;
const RUN = { seconds: 3, bytes: MIB } as const;

const CPU_LIMIT_MS = 900;

type Docker = ReturnType<typeof dockerClient>;
type AttachedResult =
  | { reason: "wall" }
  | { reason: "output" }
  | { reason: "exited"; exitCode: number | null; stdout: Buffer };

function dockerClient(config: string) {
  const prefix = [
    "--config",
    config,
    "--host",
    process.env.JUDGE_DOCKER_HOST || "unix:///var/run/docker.sock",
  ];
  const env = { PATH: process.env.PATH };
  return {
    async command(...args: string[]) {
      const { stdout } = await exec("docker", [...prefix, ...args], {
        env,
        timeout: 10_000,
      });
      return stdout.trim();
    },
    attach(name: string) {
      return spawn(
        "docker",
        [...prefix, "start", "--attach", "--interactive", name],
        { env },
      );
    },
  };
}

function attachedOutput(
  docker: Docker,
  container: string,
  input: Buffer,
  seconds: number,
  bytes: number,
): Promise<AttachedResult> {
  const child = docker.attach(container);
  return new Promise((resolve, reject) => {
    let size = 0;
    let limited = false;
    const stdout: Buffer[] = [];

    function stop(reason: "wall" | "output") {
      if (limited) return;
      limited = true;
      clearTimeout(timer);
      // Killing the Docker client alone can leave the submission running.
      void docker
        .command("rm", "--force", container)
        .then(() => resolve({ reason }), reject)
        .finally(() => child.kill());
    }

    function read(chunk: Buffer, capture: boolean) {
      if (limited) return;
      size += chunk.length;
      if (size > bytes) {
        stop("output");
      } else if (capture) {
        stdout.push(chunk);
      }
    }

    const timer = setTimeout(() => stop("wall"), seconds * 1000);
    child.stdout.on("data", (chunk: Buffer) => read(chunk, true));
    child.stderr.on("data", (chunk: Buffer) => read(chunk, false));
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") {
        clearTimeout(timer);
        reject(error);
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      if (!limited)
        resolve({ reason: "exited", exitCode, stdout: Buffer.concat(stdout) });
    });
    child.stdin.end(input);
  });
}

async function runContainer(
  docker: Docker,
  phase: "compile" | "run" | "analyze",
  input: Buffer,
  executableBytes = 0,
) {
  const { seconds, bytes } = phase === "run" ? RUN : COMPILE;
  const container = `leetkob-${randomUUID()}`;
  const cpu = phase === "run" ? "1:2" : "10:11";
  await docker.command(
    "create",
    "--name",
    container,
    "--label",
    "leetkob.sandbox=pa3",
    "--label",
    `leetkob.phase=${phase}`,
    "--pull",
    "never",
    "--interactive",
    "--network",
    "none",
    "--user",
    "65532:65532",
    "--cpus",
    "1",
    "--memory",
    "256m",
    "--memory-swap",
    "256m",
    "--pids-limit",
    "16",
    "--cgroupns",
    "private",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--read-only",
    "--ipc",
    "none",
    "--tmpfs",
    "/work:rw,exec,nosuid,nodev,size=32m,mode=1777",
    "--ulimit",
    `cpu=${cpu}`,
    "--ulimit",
    "core=0:0",
    "--ulimit",
    `fsize=${COMPILE.bytes}:${COMPILE.bytes}`,
    "--log-driver",
    "none",
    IMAGE,
    // Backstop for a worker crash before it can remove the container.
    `${seconds + 1}s`,
    "/opt/leetkob/entrypoint.sh",
    phase,
    String(executableBytes),
  );

  let removed = false;
  try {
    const attached = await attachedOutput(
      docker,
      container,
      input,
      seconds,
      bytes,
    );
    if (attached.reason !== "exited") {
      removed = true;
      return attached;
    }
    const state = await docker.command(
      "inspect",
      "--format",
      "{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}} {{.State.StartedAt}} {{.State.FinishedAt}}",
      container,
    );
    const [status, code, oom, started, finished] = state.split(" ");
    if (status !== "exited" || code !== String(attached.exitCode)) {
      throw new Error("Docker did not return a completed sandbox run");
    }
    return {
      ...attached,
      oom: oom === "true",
      elapsedMs: Date.parse(finished ?? "") - Date.parse(started ?? ""),
    };
  } finally {
    if (!removed) await docker.command("rm", "--force", container);
  }
}

async function withDocker<T>(run: (docker: Docker) => Promise<T>): Promise<T> {
  const config = await mkdtemp(join(tmpdir(), "leetkob-docker-"));
  try {
    // An empty CLI config prevents Docker from injecting client proxy credentials.
    const docker = dockerClient(config);
    const limits = await docker.command(
      "info",
      "--format",
      "{{.OSType}} {{.CgroupVersion}} {{.MemoryLimit}} {{.SwapLimit}} {{.PidsLimit}} {{.CPUCfsQuota}}",
    );
    if (limits !== "linux 2 true true true true") {
      throw new Error(
        "Docker requires Linux cgroup v2 with CPU, memory, swap and PID limits",
      );
    }
    return await run(docker);
  } finally {
    await rm(config, { recursive: true, force: true });
  }
}

function matchesOutput(output: Buffer, test: JudgeCase): boolean {
  if (test.outputComparison !== "ignore-trailing-whitespace") {
    return output.equals(Buffer.from(test.expectedOutput));
  }
  const actual = output.toString("utf8");
  return (
    Buffer.from(actual).equals(output) &&
    trimLineEnds(actual) === trimLineEnds(test.expectedOutput)
  );
}

export const judgeInDocker: JudgeSubmission = (source, cases) =>
  withDocker(async (docker) => {
    const compiled = await runContainer(docker, "compile", Buffer.from(source));
    if (
      compiled.reason !== "exited" ||
      compiled.exitCode !== 0 ||
      compiled.stdout.length === 0
    ) {
      return { verdict: "CE", tests: [] };
    }
    const executable = compiled.stdout;
    const tests: { verdict: TestVerdict }[] = [];
    for (const test of cases) {
      const run = await runContainer(
        docker,
        "run",
        Buffer.concat([executable, Buffer.from(test.input)]),
        executable.length,
      );
      let testVerdict: TestVerdict;
      if (run.reason === "wall") testVerdict = "TLE";
      else if (run.reason === "output") testVerdict = "RE";
      else if (run.oom) testVerdict = "MLE";
      // shortcut: a program that also idles for the whole CPU budget still reads
      // as TLE instead of RE, use a supervisor if that label starts to matter.
      else if (
        (run.exitCode === 152 || run.exitCode === 137) &&
        !(run.elapsedMs < CPU_LIMIT_MS)
      )
        testVerdict = "TLE";
      else if (run.exitCode !== 0) testVerdict = "RE";
      else testVerdict = matchesOutput(run.stdout, test) ? "AC" : "WA";
      tests.push({ verdict: testVerdict });
    }
    return summarizeJudgeTests(tests);
  });

export function analyzeCppInDocker(
  source: string,
): Promise<readonly CppFact[] | undefined> {
  return withDocker(async (docker) => {
    const analysis = await runContainer(docker, "analyze", Buffer.from(source));
    if (analysis.reason !== "exited" || analysis.exitCode !== 0)
      return undefined;
    return parseCppFacts(analysis.stdout.toString("utf8"));
  });
}

// A worker that died mid-run cannot remove its own stopped containers.
export function removeStaleContainers(): Promise<void> {
  return withDocker(async (docker) => {
    await docker.command(
      "container",
      "prune",
      "--force",
      "--filter",
      "label=leetkob.sandbox=pa3",
      "--filter",
      "until=2m",
    );
  });
}
