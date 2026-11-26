import type { JudgeResult } from "./judge.model.js";

export function summarizeJudgeTests(tests: JudgeResult["tests"]): JudgeResult {
  const firstFailure = tests.find(({ verdict }) => verdict !== "AC");
  return { verdict: firstFailure?.verdict ?? "AC", tests };
}
