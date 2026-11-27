import { spawnSync } from "node:child_process";
import { error as reportError } from "node:console";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import {
  readConstraintDataset,
  resolveConstraintDatasetArguments,
  writeConstraintDatasetReports,
} from "../dist/constraints/presentation/constraint-dataset.command.js";

try {
  const { root, output, log } = await resolveConstraintDatasetArguments(
    process.argv.slice(2),
  );
  const submissions = await readConstraintDataset(root);

  const config = await mkdtemp(join(tmpdir(), "leetkob-offline-docker-"));
  try {
    const daemon = [
      "--config",
      config,
      "--host",
      process.env.JUDGE_DOCKER_HOST || "unix:///var/run/docker.sock",
    ];
    const env = { PATH: process.env.PATH };
    const capabilities = spawnSync(
      "docker",
      [
        ...daemon,
        "info",
        "--format",
        "{{.OSType}} {{.CgroupVersion}} {{.MemoryLimit}} {{.SwapLimit}} {{.PidsLimit}} {{.CPUCfsQuota}}",
      ],
      { env, encoding: "utf8", timeout: 10_000, maxBuffer: 1024 * 1024 },
    );
    if (
      capabilities.status !== 0 ||
      capabilities.stdout.trim() !== "linux 2 true true true true"
    ) {
      throw new Error(
        "Offline checker requires Linux Docker with cgroup v2 and CPU, memory, swap, and PID limits.",
      );
    }
    const result = spawnSync(
      "docker",
      [
        ...daemon,
        "run",
        "--rm",
        "--interactive",
        "--pull",
        "never",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--read-only",
        "--tmpfs",
        "/work:rw,noexec,nosuid,nodev,size=32m,mode=1777",
        "--memory",
        "512m",
        "--memory-swap",
        "512m",
        "--cpus",
        "1",
        "--pids-limit",
        "32",
        "--cgroupns",
        "private",
        "--ipc",
        "none",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--ulimit",
        "core=0:0",
        "--log-driver",
        "none",
        "leetkob-checker:pa3",
      ],
      {
        env,
        input: JSON.stringify(submissions),
        encoding: "utf8",
        timeout: 600_000,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(result.stderr.trim() || "Offline checker failed.");
    }

    const reports = JSON.parse(result.stdout);
    if (
      !Array.isArray(reports?.predictions) ||
      !reports.predictions.every((record) => typeof record === "string") ||
      !Array.isArray(reports?.callLog) ||
      !reports.callLog.every((record) => typeof record === "string")
    ) {
      throw new Error("Invalid offline checker output.");
    }
    await writeConstraintDatasetReports(reports, output, log);
  } finally {
    await rm(config, { recursive: true, force: true });
  }
} catch (error) {
  reportError(
    error instanceof Error ? error.message : "Offline checker failed.",
  );
  process.exitCode = 1;
}
