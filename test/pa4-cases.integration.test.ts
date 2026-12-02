import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { readConstraintDataset } from "../backend/src/constraints/presentation/constraint-dataset.command.js";

it.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "accepts all ten PA4 cases against their functional tests",
  async () => {
    const { judgeInDocker } = await import(
      "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
    );
    const root = fileURLToPath(new URL("../pa4-cases/", import.meta.url));
    const directory = join(root, "problems", "sum-range", "tests");
    const names = (await readdir(directory))
      .filter((name) => name.endsWith(".in"))
      .sort();
    const tests = await Promise.all(
      names.map(async (name) => ({
        input: await readFile(join(directory, name), "utf8"),
        expectedOutput: await readFile(
          join(directory, name.replace(/\.in$/, ".out")),
          "utf8",
        ),
      })),
    );
    const submissions = await readConstraintDataset(root);
    expect(tests).toHaveLength(3);
    expect(submissions).toHaveLength(10);
    for (const { source, solution } of submissions) {
      const result = await judgeInDocker(source, tests);
      expect(result.verdict, solution).toBe("AC");
    }
  },
  90_000,
);
