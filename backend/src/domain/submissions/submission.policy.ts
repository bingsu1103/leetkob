import type { JudgeResult } from "./submission.model.js";

export function isValidSource(source: string | undefined): source is string {
  return (
    source !== undefined &&
    source.trim() !== "" &&
    new TextEncoder().encode(source).length <= 64 * 1024
  );
}

export function summarizeJudgeTests(tests: JudgeResult["tests"]): JudgeResult {
  const firstFailure = tests.find(({ verdict }) => verdict !== "AC");
  return { verdict: firstFailure?.verdict ?? "AC", tests };
}
