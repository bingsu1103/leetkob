export interface JudgeCase {
  input: string;
  expectedOutput: string;
}

export type TestVerdict = "AC" | "WA" | "TLE" | "MLE" | "RE";

export interface JudgeResult {
  verdict: TestVerdict | "CE";
  tests: readonly { verdict: TestVerdict }[];
}
