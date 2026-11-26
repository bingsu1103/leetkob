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
