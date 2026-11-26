import { readFile, readdir, realpath, writeFile } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

import { createConstraintChecker } from "./application/check-constraints.js";
import type { Constraint } from "./domain/hard-rules.js";
import { analyzeCppInDocker } from "./infrastructure/docker-sandbox.js";

function isConstraint(value: unknown): value is Constraint {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    "text" in value &&
    typeof value.text === "string" &&
    "deduction" in value &&
    typeof value.deduction === "number" &&
    Number.isFinite(value.deduction)
  );
}

async function readConstraints(path: string): Promise<readonly Constraint[]> {
  const raw: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!Array.isArray(raw) || !raw.every(isConstraint)) {
    throw new Error(`Invalid constraints: ${path}`);
  }
  return raw;
}

async function datasetPath(root: string, ...parts: string[]): Promise<string> {
  const path = await realpath(join(root, ...parts));
  const location = relative(root, path);
  if (
    location === ".." ||
    location.startsWith(`..${sep}`) ||
    isAbsolute(location)
  ) {
    throw new Error("A dataset input points outside its directory.");
  }
  return path;
}

async function reportPath(root: string, path: string): Promise<string> {
  const requested = resolve(path);
  const target = await realpath(requested).catch(
    async (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return join(await realpath(dirname(requested)), basename(requested));
    },
  );
  const [entry] = relative(root, target).split(sep);
  if (
    entry === "" ||
    [
      ".git",
      "problems",
      "solutions",
      "eval.mjs",
      "labels.jsonl",
      "README.md",
    ].some((reserved) => reserved === entry)
  ) {
    throw new Error("Report paths must preserve the original dataset files.");
  }
  return target;
}

async function main() {
  const [dataset, outputPath, logPath] = process.argv.slice(2);
  if (!dataset || !outputPath) {
    throw new Error(
      "Usage: check:constraints <dataset> <predictions.jsonl> [call-log.jsonl]",
    );
  }

  const root = await realpath(dataset);
  const output = await reportPath(root, outputPath);
  const log =
    logPath === undefined ? undefined : await reportPath(root, logPath);
  if (log === output)
    throw new Error("Use separate paths for predictions and the call log.");

  const checker = createConstraintChecker({
    analyze: analyzeCppInDocker,
    modelOff: process.env.MODEL_OFF === "1",
  });
  const predictions: string[] = [];
  const calls: string[] = [];
  const solutions = await datasetPath(root, "solutions");
  const problems = await readdir(solutions, { withFileTypes: true });
  for (const problem of problems
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    const constraints = await readConstraints(
      await datasetPath(root, "problems", problem, "constraints.json"),
    );
    const directory = await datasetPath(root, "solutions", problem);
    const files = await readdir(directory, { withFileTypes: true });
    for (const file of files
      .filter((entry) => entry.isFile() && entry.name.endsWith(".cpp"))
      .map((entry) => entry.name)
      .sort()) {
      const solution = `${problem}/${file.slice(0, -4)}`;
      const source = await readFile(
        await datasetPath(root, "solutions", problem, file),
        "utf8",
      );
      for (const { method, ...decision } of await checker(
        source,
        constraints,
      )) {
        predictions.push(JSON.stringify({ solution, ...decision }));
        calls.push(
          JSON.stringify({
            solution,
            constraint: decision.constraint,
            method,
            modelCalled: method === "model",
          }),
        );
      }
    }
  }

  await writeFile(output, predictions.join("\n") + "\n");
  if (log) await writeFile(log, calls.join("\n") + "\n");
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Constraint check failed",
  );
  process.exitCode = 1;
}
