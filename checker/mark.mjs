import { execFileSync, spawnSync } from "node:child_process";
import { error } from "node:console";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL, fileURLToPath } from "node:url";

import process from "node:process";

import { readBanList } from "../dist/constraints/domain/ban-list.policy.js";
import {
  readConstraintDataset,
  resolveConstraintDatasetArguments,
  writeConstraintDatasetReports,
} from "../dist/constraints/presentation/constraint-dataset.command.js";

function parseLines(text) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const key = ({ solution, constraint }) =>
  JSON.stringify([solution, constraint]);

try {
  const { root, output } = await resolveConstraintDatasetArguments(
    process.argv.slice(2),
  );
  if (process.argv.length !== 4)
    throw new Error("Usage: node checker/mark.mjs DATA OUTPUT");
  const submissions = await readConstraintDataset(root);
  const temp = await mkdtemp(join(tmpdir(), "leetkob-marking-"));
  try {
    const hardOutput = join(temp, "hard.jsonl");
    const hardKeys = new Set();
    const semanticInput = [];
    for (const submission of submissions) {
      const constraints = [];
      for (const { id, text, deduction } of submission.constraints) {
        if (readBanList(text))
          hardKeys.add(key({ solution: submission.solution, constraint: id }));
        else constraints.push({ id, text, deduction });
      }
      if (constraints.length)
        semanticInput.push({ ...submission, constraints });
    }

    const predictions = [];
    if (hardKeys.size) {
      execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL("./run.mjs", import.meta.url)),
          root,
          hardOutput,
        ],
        {
          env: {
            PATH: process.env.PATH,
            JUDGE_DOCKER_HOST: process.env.JUDGE_DOCKER_HOST,
          },
          stdio: "inherit",
          timeout: 605_000,
        },
      );
      const hardRecords = parseLines(await readFile(hardOutput, "utf8"));
      for (const record of hardRecords) {
        if (hardKeys.delete(key(record)))
          predictions.push(JSON.stringify(record));
      }
      if (hardKeys.size)
        throw new Error(
          "Missing prediction from the isolated hard-rule phase.",
        );
    }

    if (semanticInput.length) {
      const modelEnvironment = Object.keys(process.env)
        .filter((name) =>
          [
            "MODEL_OFF",
            "MODEL_PROVIDER",
            "MODEL_NAME",
            "MODEL_9ROUTER_ENDPOINT",
            "MODEL_API_KEY",
            "MODEL_SPENDING_CAP_USD_PER_LAB",
            "MODEL_MONTHLY_SPENDING_CAP_USD",
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "NO_PROXY",
            "http_proxy",
            "https_proxy",
            "no_proxy",
          ].includes(name),
        )
        .flatMap((name) => ["--env", name]);
      const result = spawnSync(
        "docker",
        [
          "run",
          "--rm",
          "--interactive",
          "--pull",
          "never",
          "--network",
          process.env.MODEL_OFF === "1"
            ? "none"
            : process.env.PA4_MODEL_NETWORK || "bridge",
          "--read-only",
          "--cap-drop",
          "ALL",
          "--security-opt",
          "no-new-privileges",
          "--pids-limit",
          "64",
          "--memory",
          "512m",
          "--memory-swap",
          "512m",
          "--cpus",
          "1",
          "--log-driver",
          "none",
          ...modelEnvironment,
          "leetkob-marking:pa4",
        ],
        {
          input: JSON.stringify(semanticInput),
          encoding: "utf8",
          timeout: 1_145_000,
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      if (result.error) throw result.error;
      if (result.status !== 0)
        throw new Error(result.stderr.trim() || "Marking model phase failed.");
      const report = JSON.parse(result.stdout);
      if (
        !Array.isArray(report?.predictions) ||
        !report.predictions.every((line) => typeof line === "string")
      )
        throw new Error("Invalid marking model output.");
      predictions.push(...report.predictions);
    }
    await writeConstraintDatasetReports({ predictions, callLog: [] }, output);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
} catch (cause) {
  error(cause instanceof Error ? cause.message : "Marking checker failed.");
  process.exitCode = 1;
}
