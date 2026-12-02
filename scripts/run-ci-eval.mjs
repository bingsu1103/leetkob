import { spawnSync } from "node:child_process";
import { error, log } from "node:console";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const repository = resolve(import.meta.dirname, "..");
const offlineEnvironment = { PATH: process.env.PATH, MODEL_OFF: "1" };
const zeroCost = { modelCalls: 0, costUsd: 0 };
const verdicts = new Set(["pass", "violation", "unsure"]);

function options() {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      report: { type: "string" },
      checker: { type: "string", default: join(repository, "checker/run.mjs") },
      scorer: { type: "string", default: join(repository, "dev-set/eval.mjs") },
      commit: { type: "string" },
      "checker-version": { type: "string" },
      repeats: { type: "string", default: "1" },
    },
  });
  if (!values.data || !values.report || !["1", "3"].includes(values.repeats)) {
    throw new Error("Expected --data, --report, and either one or three runs.");
  }

  const data = realpathSync(values.data);
  const requested = resolve(values.report);
  const report = join(realpathSync(dirname(requested)), basename(requested));
  const checker = realpathSync(values.checker);
  const scorer = realpathSync(values.scorer);
  const datasets = [
    data,
    join(repository, "dev-set"),
    join(repository, "eval-cases"),
  ];
  if (
    datasets.some((root) => {
      const path = relative(root, report);
      return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
    }) ||
    report === checker ||
    report === scorer
  ) {
    throw new Error(
      "Use a report path outside the datasets and checker inputs.",
    );
  }

  const dataset = basename(data);
  const commit =
    values.commit ??
    spawnSync("git", ["rev-parse", "HEAD"], {
      cwd: repository,
      env: offlineEnvironment,
      encoding: "utf8",
      timeout: 5_000,
      killSignal: "SIGKILL",
    }).stdout?.trim();
  const checkerVersion =
    values["checker-version"] ??
    JSON.parse(readFileSync(join(repository, "package.json"), "utf8")).version;
  if (
    !/^[a-z0-9][a-z0-9-]{0,79}$/.test(dataset) ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit ?? "") ||
    !/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,79}$/.test(checkerVersion ?? "")
  ) {
    throw new Error("Invalid dataset name, commit or checker version.");
  }
  return {
    data,
    report,
    checker,
    scorer,
    dataset,
    commit,
    checkerVersion,
    repeats: Number(values.repeats),
  };
}

function jsonLines(path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

function pairRecords(path, valueOf) {
  const pairs = new Map();
  for (const record of jsonLines(path)) {
    if (
      typeof record?.solution !== "string" ||
      !record.solution ||
      typeof record.constraint !== "string" ||
      !record.constraint
    ) {
      throw new Error("Invalid eval pair.");
    }
    const key = JSON.stringify([record.solution, record.constraint]);
    if (pairs.has(key)) throw new Error("Duplicate eval pair.");
    pairs.set(key, valueOf(record));
  }
  if (pairs.size === 0) throw new Error("Empty eval input.");
  return pairs;
}

function requireSamePairs(actual, expected) {
  if (
    actual.size !== expected.size ||
    [...expected.keys()].some((key) => !actual.has(key))
  ) {
    throw new Error("Eval pairs do not match the dataset labels.");
  }
}

function readPredictions(path, labels) {
  const predictions = pairRecords(path, ({ verdict }) => {
    if (!verdicts.has(verdict)) throw new Error("Invalid verdict.");
    return verdict;
  });
  requireSamePairs(predictions, labels);
  return predictions;
}

function readCost(path, labels) {
  const audit = pairRecords(
    path,
    ({ modelCalled, costUsd, providerRequestId }) => {
      if (
        modelCalled !== false ||
        (costUsd ?? 0) !== 0 ||
        (providerRequestId ?? null) !== null
      ) {
        throw new Error("Model activity in an offline eval.");
      }
      return modelCalled;
    },
  );
  requireSamePairs(audit, labels);
  return zeroCost;
}

function readMetrics(path, labels, predictions, status) {
  const {
    pairs,
    passLabels,
    violationLabels,
    wrongful,
    caught,
    recall,
    unsure,
    unsureRate,
    missing,
    pass,
  } = JSON.parse(readFileSync(path, "utf8"));
  const count = [...labels.values()].filter(
    (label) => label === "violation",
  ).length;
  const unsureCount = [...predictions.values()].filter(
    (verdict) => verdict === "unsure",
  ).length;
  const meetsThresholds = wrongful === 0 && recall >= 0.9 && unsureRate <= 0.2;
  if (
    pairs !== labels.size ||
    violationLabels !== count ||
    passLabels !== pairs - violationLabels ||
    !Number.isSafeInteger(wrongful) ||
    wrongful < 0 ||
    wrongful > passLabels ||
    !Number.isSafeInteger(caught) ||
    caught < 0 ||
    caught > violationLabels ||
    recall !== (violationLabels === 0 ? 1 : caught / violationLabels) ||
    unsure !== unsureCount ||
    unsureRate !== unsure / pairs ||
    missing !== 0 ||
    pass !== (status === 0) ||
    pass !== meetsThresholds
  )
    throw new Error("Invalid scorer summary.");
  return {
    pairs,
    passLabels,
    violationLabels,
    wrongful,
    caught,
    recall,
    unsure,
    unsureRate,
    missing,
  };
}

function nodeStatus(script, args, timeout) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: repository,
    env: offlineEnvironment,
    stdio: "ignore",
    timeout,
    killSignal: "SIGKILL",
  });
  return result.error ? null : result.status;
}

function evaluate({ checker, scorer, data }, directory) {
  mkdirSync(directory);
  const runAt = new Date().toISOString();
  const predictionsPath = join(directory, "predictions.jsonl");
  const auditPath = join(directory, "audit.jsonl");
  const scorePath = join(directory, "score.json");
  const run = { runAt, metrics: null, exitCode: 2, cost: null };
  let failure = "scorer-input-invalid";
  try {
    const labels = pairRecords(join(data, "labels.jsonl"), ({ label }) => {
      if (label !== "pass" && label !== "violation")
        throw new Error("Invalid label.");
      return label;
    });
    failure = "checker-failed";
    if (
      nodeStatus(checker, [data, predictionsPath, auditPath], 615_000) !== 0
    ) {
      throw new Error("Checker did not complete successfully.");
    }
    failure = "predictions-invalid";
    const predictions = readPredictions(predictionsPath, labels);
    failure = "cost-audit-invalid";
    run.cost = readCost(auditPath, labels);
    failure = "scorer-input-invalid";
    const status = nodeStatus(
      scorer,
      ["--data", data, "--predictions", predictionsPath, "--json", scorePath],
      60_000,
    );
    if (status !== 0 && status !== 1)
      throw new Error("Scoring could not complete.");
    failure = "score-summary-invalid";
    run.metrics = readMetrics(scorePath, labels, predictions, status);
    run.exitCode = status;
    return { run, predictions };
  } catch {
    return { run: { ...run, failure } };
  }
}

function repeatSummary(results) {
  const runs = results.map(({ run }) => run);
  if (runs.some(({ exitCode }) => exitCode === 2)) {
    return {
      changedPairs: null,
      recallRange: null,
      unsureRateRange: null,
      runs,
    };
  }
  const [reference, ...comparisons] = results;
  const changedPairs = [...reference.predictions].filter(([key, verdict]) =>
    comparisons.some(({ predictions }) => predictions.get(key) !== verdict),
  ).length;
  const range = (key) => {
    const values = runs.map(({ metrics }) => metrics[key]);
    return { min: Math.min(...values), max: Math.max(...values) };
  };
  return {
    changedPairs,
    recallRange: range("recall"),
    unsureRateRange: range("unsureRate"),
    runs,
  };
}

function writeReport(reportPath, report) {
  const temporary = mkdtempSync(
    join(dirname(reportPath), ".leetkob-eval-report-"),
  );
  try {
    const stagedReport = join(temporary, "report");
    writeFileSync(stagedReport, JSON.stringify(report, null, 2) + "\n", {
      mode: 0o600,
    });
    renameSync(stagedReport, reportPath);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function main() {
  const config = options();
  const temporary = mkdtempSync(join(tmpdir(), "leetkob-ci-eval-"));
  try {
    const results = Array.from({ length: config.repeats }, (_, index) =>
      evaluate(config, join(temporary, `run-${index + 1}`)),
    );
    const { run } = results.reduce((worst, current) =>
      current.run.exitCode >= worst.run.exitCode ? current : worst,
    );
    writeReport(config.report, {
      commit: config.commit,
      checkerVersion: config.checkerVersion,
      dataset: config.dataset,
      ...run,
      ...(config.repeats === 3 && { repeatSummary: repeatSummary(results) }),
    });
    if (run.exitCode === 0) log(`Eval passed for ${config.dataset}.`);
    else
      error(
        `Eval failed for ${config.dataset} (${run.failure ?? "thresholds"}).`,
      );
    return run.exitCode;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  process.exitCode = main();
} catch {
  error(
    "Eval could not start or write its report. Provide a dataset, writable report path and valid options.",
  );
  error(
    "Usage: node scripts/run-ci-eval.mjs --data <dataset-dir> --report <report.json> [--repeats 3]",
  );
  process.exitCode = 2;
}
