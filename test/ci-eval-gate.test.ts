import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(
  new URL("../scripts/run-ci-eval.mjs", import.meta.url),
);
const commit = "0123456789abcdef0123456789abcdef01234567";
const labels = Array.from({ length: 6 }, (_, index) => ({
  solution: `fixture/s0${index + 1}`,
  constraint: "C1",
  label: index === 0 ? "violation" : "pass",
}));
const labelFile =
  labels.map((label) => JSON.stringify(label)).join("\n") + "\n";

const checker = String.raw`
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const [data, output, audit] = process.argv.slice(2);
const fixture = dirname(data);
const sequenceFile = join(fixture, "run-number");
const run = existsSync(sequenceFile) ? Number(readFileSync(sequenceFile, "utf8")) : 0;
writeFileSync(sequenceFile, String(run + 1));
if (process.env.MODEL_OFF !== "1" || process.env.SYNTHETIC_EVAL_SECRET) process.exit(44);
const mode = readFileSync(join(fixture, "mode"), "utf8");
const labels = readFileSync(join(data, "labels.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
const writeRows = (file, rows) => writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
const rows = labels.map(({ solution, constraint, label }, index) => ({
  solution, constraint,
  verdict: (mode === "wrongful" && index === 1) ? "violation"
    : (mode === "repeated" && run === 1 && (index === 1 || index === 2)) ? "unsure"
    : (mode === "repeated" && run === 2 && index === 0) ? "pass"
    : (mode === "repeated" && run === 2 && index === 1) ? "unsure"
    : label,
  evidence: [{ line: 1, text: "private diagnostic" }],
}));
if (mode === "checker-failed") {
  console.error("private diagnostic");
  process.exit(33);
}
if (mode === "malformed-predictions" || (mode === "repeated-invalid" && run === 1)) writeFileSync(output, "{{ malformed");
else if (mode === "incomplete-predictions") writeRows(output, rows.slice(0, -1));
else if (mode !== "no-predictions") writeRows(output, rows);
if (mode !== "no-audit") writeRows(audit, rows.map(({ solution, constraint }) => ({
  solution, constraint, method: "model-off", modelCalled: mode === "provider-called",
})));
`;

const scorer = String.raw`
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const args = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  args.set(process.argv[index], process.argv[index + 1]);
}
const data = args.get("--data");
const mode = readFileSync(join(dirname(data), "mode"), "utf8");
const labels = readFileSync(join(data, "labels.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
if (mode === "invalid-scorer-input") {
  console.error("private diagnostic");
  process.exit(2);
}
const predictions = readFileSync(args.get("--predictions"), "utf8").trim().split("\n").map(JSON.parse);
const predicted = new Map(predictions.map(({ solution, verdict }) => [solution, verdict]));
const pairs = labels.length;
const violationLabels = labels.filter(({ label }) => label === "violation").length;
const wrongful = labels.filter(({ solution, label }) => label === "pass" && predicted.get(solution) === "violation").length;
const caught = labels.filter(({ solution, label }) => label === "violation" && predicted.get(solution) === "violation").length;
const missing = labels.filter(({ solution }) => !predicted.has(solution)).length;
const unsure = missing + predictions.filter(({ verdict }) => verdict === "unsure").length;
const recall = caught / violationLabels;
const unsureRate = unsure / pairs;
const pass = wrongful === 0 && recall >= 0.9 && unsureRate <= 0.2;
const summary = { pairs, passLabels: pairs - violationLabels, violationLabels, wrongful, caught,
  recall, unsure, unsureRate, missing, pass, thresholds: { maxWrongful: 0, minRecall: 0.9, maxUnsure: 0.2 },
  wrongfulPairs: ["private diagnostic"], missedPairs: ["private diagnostic"] };
if (mode === "malformed-summary") writeFileSync(args.get("--json"), JSON.stringify({ ...summary, recall: "invalid" }));
else if (mode !== "no-summary") writeFileSync(args.get("--json"), JSON.stringify(summary));
process.exit(pass ? 0 : 1);
`;

describe("offline eval gate", () => {
  let workspace: string;
  let dataset: string;
  let report: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), "leetkob-eval-test-"));
    dataset = join(workspace, "fixture");
    report = join(workspace, "report.json");
    mkdirSync(dataset);
    writeFileSync(join(dataset, "labels.jsonl"), labelFile);
    writeFileSync(join(workspace, "checker.mjs"), checker);
    writeFileSync(join(workspace, "scorer.mjs"), scorer);
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  function run(mode: string, repeats = 1, output = report) {
    writeFileSync(join(workspace, "mode"), mode);
    return spawnSync(
      process.execPath,
      [
        script,
        "--data",
        dataset,
        "--report",
        output,
        "--checker",
        join(workspace, "checker.mjs"),
        "--scorer",
        join(workspace, "scorer.mjs"),
        "--commit",
        commit,
        "--checker-version",
        "synthetic-1",
        "--repeats",
        String(repeats),
      ],
      {
        encoding: "utf8",
        env: { PATH: process.env.PATH, SYNTHETIC_EVAL_SECRET: "unshared" },
        timeout: 5_000,
      },
    );
  }

  function readReport(): unknown {
    return JSON.parse(readFileSync(report, "utf8")) as unknown;
  }

  it("emits a new aggregate report when the scorer passes", () => {
    writeFileSync(report, "{}");

    const result = run("pass");

    expect(result.status, result.stderr).toBe(0);
    expect(readReport()).toEqual({
      commit,
      checkerVersion: "synthetic-1",
      dataset: "fixture",
      runAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown,
      metrics: {
        pairs: 6,
        passLabels: 5,
        violationLabels: 1,
        wrongful: 0,
        caught: 1,
        recall: 1,
        unsure: 0,
        unsureRate: 0,
        missing: 0,
      },
      exitCode: 0,
      cost: { modelCalls: 0, costUsd: 0 },
    });
    expect(readFileSync(report, "utf8")).not.toContain("private diagnostic");
  });

  it("preserves the scorer's threshold failure and aggregate metrics", () => {
    const result = run("wrongful");

    expect(result.status, result.stderr).toBe(1);
    expect(readReport()).toMatchObject({
      exitCode: 1,
      metrics: { wrongful: 1, recall: 1, unsure: 0 },
    });
  });

  it.each([
    ["invalid-scorer-input", "scorer-input-invalid"],
    ["no-predictions", "predictions-invalid"],
    ["malformed-predictions", "predictions-invalid"],
    ["incomplete-predictions", "predictions-invalid"],
    ["no-summary", "score-summary-invalid"],
    ["malformed-summary", "score-summary-invalid"],
    ["no-audit", "cost-audit-invalid"],
    ["provider-called", "cost-audit-invalid"],
    ["checker-failed", "checker-failed"],
  ])("fails closed on %s", (mode, failure) => {
    writeFileSync(report, '{"exitCode":0}');

    const result = run(mode);

    expect(result.status, result.stderr).toBe(2);
    expect(readReport()).toMatchObject({ exitCode: 2, failure });
    expect(
      `${result.stdout}${result.stderr}${readFileSync(report, "utf8")}`,
    ).not.toContain("private diagnostic");
  });

  it("summarizes changed verdict pairs, metric ranges and costs over three fresh runs", () => {
    const result = run("repeated", 3);

    expect(result.status, result.stderr).toBe(1);
    expect(readReport()).toMatchObject({
      exitCode: 1,
      metrics: { recall: 0, unsure: 1 },
      repeatSummary: {
        changedPairs: 3,
        recallRange: { min: 0, max: 1 },
        unsureRateRange: { min: 0, max: 1 / 3 },
        runs: [
          { exitCode: 0, cost: { modelCalls: 0, costUsd: 0 } },
          { exitCode: 1, cost: { modelCalls: 0, costUsd: 0 } },
          { exitCode: 1, cost: { modelCalls: 0, costUsd: 0 } },
        ],
      },
    });
  });

  it("leaves stability metrics unavailable when a repeat is invalid", () => {
    const result = run("repeated-invalid", 3);

    expect(result.status, result.stderr).toBe(2);
    expect(readReport()).toMatchObject({
      exitCode: 2,
      failure: "predictions-invalid",
      repeatSummary: {
        changedPairs: null,
        recallRange: null,
        unsureRateRange: null,
        runs: [{ exitCode: 0 }, { exitCode: 2 }, { exitCode: 0 }],
      },
    });
  });

  it("rejects a report target inside a dataset", () => {
    const labelsPath = join(dataset, "labels.jsonl");

    const result = run("pass", 1, labelsPath);

    expect(result.status, result.stderr).toBe(2);
    expect(readFileSync(labelsPath, "utf8")).toBe(labelFile);
  });
});
