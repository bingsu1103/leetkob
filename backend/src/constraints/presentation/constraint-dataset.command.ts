import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

import type { CheckConstraints } from "../application/constraint-checker.port.js";
import type { ModelCallAudit } from "../application/model-call-audit.port.js";
import type { Constraint } from "../domain/constraint.model.js";

interface DatasetAuditOptions {
  takeModelAudit: (
    solution: string,
    constraint: string,
  ) => ModelCallAudit | undefined;
  recordPrompts?: boolean;
  budgetScope?: string;
}

export interface DatasetSubmission {
  solution: string;
  labId: string;
  statement: string;
  source: string;
  constraints: readonly Constraint[];
}

interface DatasetReports {
  predictions: readonly string[];
  callLog: readonly string[];
}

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

export function isDatasetSubmission(
  value: unknown,
): value is DatasetSubmission {
  return (
    typeof value === "object" &&
    value !== null &&
    "solution" in value &&
    typeof value.solution === "string" &&
    "labId" in value &&
    typeof value.labId === "string" &&
    "statement" in value &&
    typeof value.statement === "string" &&
    "source" in value &&
    typeof value.source === "string" &&
    "constraints" in value &&
    Array.isArray(value.constraints) &&
    value.constraints.every(isConstraint)
  );
}

async function readConstraints(path: string): Promise<readonly Constraint[]> {
  const raw: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!Array.isArray(raw) || !raw.every(isConstraint)) {
    throw new Error(`Invalid constraints: ${path}`);
  }
  if (new Set(raw.map(({ id }) => id)).size !== raw.length) {
    throw new Error(`Duplicate constraint ID: ${path}`);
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
  const target = join(await realpath(dirname(requested)), basename(requested));
  const location = relative(root, target);
  if (
    location !== ".." &&
    !location.startsWith(`..${sep}`) &&
    !isAbsolute(location)
  ) {
    throw new Error("Report paths must be outside the dataset directory.");
  }
  return target;
}

async function writeReport(path: string, records: readonly string[]) {
  const temporary = await mkdtemp(join(dirname(path), ".leetkob-report-"));
  try {
    const staged = join(temporary, "report");
    await writeFile(staged, records.join("\n") + "\n", { mode: 0o600 });
    // Replace the directory entry instead of writing through a link.
    await rename(staged, path);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function resolveConstraintDatasetArguments(
  args: readonly string[],
) {
  const [dataset, outputPath, logPath] = args;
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
  return { root, output, log };
}

export async function readConstraintDataset(dataset: string) {
  const root = await realpath(dataset);
  const submissions: DatasetSubmission[] = [];
  const solutions = await datasetPath(root, "solutions");
  const problems = await readdir(solutions, { withFileTypes: true });
  for (const problem of problems
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    const constraints = await readConstraints(
      await datasetPath(root, "problems", problem, "constraints.json"),
    );
    const statement = await readFile(
      await datasetPath(root, "problems", problem, "statement.md"),
      "utf8",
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
      submissions.push({
        solution,
        labId: problem,
        statement,
        source,
        constraints,
      });
    }
  }
  return submissions;
}

export async function checkConstraintDataset(
  submissions: readonly DatasetSubmission[],
  checker: CheckConstraints,
  auditOptions?: DatasetAuditOptions,
): Promise<DatasetReports> {
  const predictions: string[] = [];
  const callLog: string[] = [];
  for (const {
    solution,
    source,
    constraints,
    labId,
    statement,
  } of submissions) {
    const decisions = await checker(source, constraints, {
      labId: auditOptions?.budgetScope
        ? `${auditOptions.budgetScope}:${labId}`
        : labId,
      submissionId: solution,
      statement,
    });
    for (const { method, constraint, verdict, evidence } of decisions) {
      predictions.push(
        JSON.stringify({ solution, constraint, verdict, evidence }),
      );
      const audit = auditOptions?.takeModelAudit(solution, constraint);
      callLog.push(
        JSON.stringify({
          solution,
          constraint,
          method,
          modelCalled: audit?.modelCalled ?? false,
          ...(audit && {
            providerRequestId: audit.providerRequestId,
            model: audit.model,
            inputTokens: audit.inputTokens,
            outputTokens: audit.outputTokens,
            latencyMs: audit.latencyMs,
            costUsd: audit.costUsd,
            status: audit.status,
            ...(auditOptions?.recordPrompts && { prompt: audit.prompt }),
          }),
        }),
      );
    }
  }
  return { predictions, callLog };
}

export async function writeConstraintDatasetReports(
  reports: DatasetReports,
  output: string,
  log?: string,
): Promise<void> {
  await writeReport(output, reports.predictions);
  if (log) await writeReport(log, reports.callLog);
}

export async function runConstraintDatasetCommand(
  args: readonly string[],
  checker: CheckConstraints,
  auditOptions?: DatasetAuditOptions,
): Promise<void> {
  const { root, output, log } = await resolveConstraintDatasetArguments(args);
  const submissions = await readConstraintDataset(root);
  const reports = await checkConstraintDataset(
    submissions,
    checker,
    auditOptions,
  );
  await writeConstraintDatasetReports(reports, output, log);
}
