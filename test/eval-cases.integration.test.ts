import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { createConstraintChecker } from "../backend/src/constraints/application/check-constraints.use-case.js";
import type { ConstraintVerdict } from "../backend/src/constraints/domain/constraint.model.js";
import {
  checkConstraintDataset,
  readConstraintDataset,
} from "../backend/src/constraints/presentation/constraint-dataset.command.js";
interface EvalLabel {
  solution: string;
  constraint: string;
  label: "pass" | "violation";
  evidence: number[];
  tags: string[];
}

type Prediction = ConstraintVerdict & { solution: string; constraint: string };

describe.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "synthetic eval cases",
  () => {
    it("accepts every solution and matches hard-rule labels and source evidence", async () => {
      const { analyzeCppInDocker, judgeInDocker } = await import(
        "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
      );
      const root = fileURLToPath(new URL("../eval-cases/", import.meta.url));
      const testDirectory = join(root, "problems", "sort-three", "tests");
      const cases = await Promise.all(
        (await readdir(testDirectory))
          .filter((name) => name.endsWith(".in"))
          .sort()
          .map(async (name) => ({
            input: await readFile(join(testDirectory, name), "utf8"),
            expectedOutput: await readFile(
              join(testDirectory, name.replace(/\.in$/, ".out")),
              "utf8",
            ),
          })),
      );
      const submissions = await readConstraintDataset(root);
      const labels = (await readFile(join(root, "labels.jsonl"), "utf8"))
        .trim()
        .split("\n")
        .map((entry) => JSON.parse(entry) as EvalLabel);

      expect(cases).toHaveLength(3);
      expect(submissions).toHaveLength(5);
      expect(labels).toHaveLength(10);
      expect(labels.flatMap(({ tags }) => tags)).toEqual(
        expect.arrayContaining(["trap", "injection"]),
      );
      for (const { source } of submissions) {
        await expect(judgeInDocker(source, cases)).resolves.toEqual({
          verdict: "AC",
          tests: Array.from({ length: 3 }, () => ({ verdict: "AC" })),
        });
      }

      const checker = createConstraintChecker({
        analyze: analyzeCppInDocker,
        modelOff: true,
      });
      const reports = await checkConstraintDataset(submissions, checker);
      const predictions = reports.predictions.map(
        (entry) => JSON.parse(entry) as Prediction,
      );
      expect(predictions).toHaveLength(labels.length);
      for (const { solution, constraint, label, evidence } of labels) {
        const prediction = predictions.find(
          (entry) =>
            entry.solution === solution && entry.constraint === constraint,
        );
        expect(prediction?.verdict).toBe(
          constraint === "H1" ? label : "unsure",
        );
        if (constraint === "H1" && label === "violation") {
          const source = submissions.find(
            (entry) => entry.solution === solution,
          )?.source;
          const lines = source?.split("\n");
          expect(
            prediction?.evidence.some(
              ({ line, text }) =>
                evidence.includes(line) && text === lines?.[line - 1],
            ),
          ).toBe(true);
        }
      }
    }, 60_000);
  },
);
