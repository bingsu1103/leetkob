import { log } from "node:console";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const [directory, repetitions] = process.argv.slice(2);
const read = (name) => readFileSync(join(directory, name), "utf8");
const jsonl = (name) =>
  read(name)
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const reports = {};
const costs = Array.from({ length: Number(repetitions) }, () => 0);
for (const dataset of ["dev-set", "pa4-cases"]) {
  const runs = costs.map((_, index) => {
    const prefix = `${dataset}-${index + 1}`;
    const metrics = JSON.parse(read(`${prefix}.metrics.json`));
    const predictions = new Map(
      jsonl(`${prefix}.predictions.jsonl`).map(
        ({ solution, constraint, verdict }) => [
          JSON.stringify([solution, constraint]),
          verdict,
        ],
      ),
    );
    const calls = jsonl(`${prefix}.calls.jsonl`).filter(
      ({ modelCalled }) => modelCalled,
    );
    costs[index] += calls.reduce(
      (total, { costUsd }) => total + Math.round(costUsd * 1e6),
      0,
    );
    return { metrics, predictions, modelCalls: calls.length };
  });
  const changes = [];
  const keys = new Set(
    runs.flatMap(({ predictions }) => [...predictions.keys()]),
  );
  for (const [first, run] of runs.entries()) {
    for (const [second, other] of runs.entries()) {
      if (second <= first) continue;
      const count = [...keys].filter(
        (key) =>
          (run.predictions.get(key) ?? "unsure") !==
          (other.predictions.get(key) ?? "unsure"),
      ).length;
      changes.push({ first: first + 1, second: second + 1, count });
    }
  }
  const range = (key) => {
    const values = runs.map(({ metrics }) => metrics[key]);
    return { min: Math.min(...values), max: Math.max(...values) };
  };
  reports[dataset] = {
    runs: runs.map(({ metrics, modelCalls }) => ({ ...metrics, modelCalls })),
    verdictChanges: changes,
    pairsChangedAcrossRuns: [...keys].filter(
      (key) =>
        new Set(runs.map(({ predictions }) => predictions.get(key) ?? "unsure"))
          .size > 1,
    ).length,
    recall: range("recall"),
    unsureRate: range("unsureRate"),
  };
}
log(
  JSON.stringify(
    { reports, costUsdByRun: costs.map((cost) => cost / 1e6) },
    null,
    2,
  ),
);
