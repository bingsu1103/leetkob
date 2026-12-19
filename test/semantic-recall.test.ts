import { expect, it } from "vitest";
import { createConstraintChecker } from "../backend/src/constraints/application/check-constraints.use-case.js";

it("preserves a semantic violation and its evidence for TA review", async () => {
  const source = "int sum(int n) { return n * (n + 1) / 2; }";
  const evidence = [{ line: 1, text: source }];
  const check = createConstraintChecker({
    analyze: () => Promise.resolve(undefined),
    model: () => Promise.resolve({ verdict: "violation", evidence }),
  });
  expect(
    await check(source, [
      {
        id: "recursive",
        text: "Compute the sum using recursion.",
        deduction: 1,
      },
    ]),
  ).toEqual([
    {
      constraint: "recursive",
      method: "model",
      verdict: "violation",
      evidence,
    },
  ]);
});
