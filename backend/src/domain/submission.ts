export interface JudgeCase {
  input: string;
  expectedOutput: string;
}

export type TestVerdict = "AC" | "WA" | "TLE" | "MLE" | "RE";

export interface JudgeResult {
  verdict: TestVerdict | "CE";
  tests: readonly { verdict: TestVerdict }[];
}

export type SubmissionStatus =
  | { id: string; status: "queued" | "running" }
  | { id: string; status: "judged"; result: JudgeResult };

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
