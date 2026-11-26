import type { JudgeCase, JudgeResult } from "../domain/judge.model.js";

export type JudgeSubmission = (
  source: string,
  tests: readonly JudgeCase[],
) => Promise<JudgeResult>;
