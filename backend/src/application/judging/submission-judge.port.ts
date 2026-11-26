import type {
  JudgeCase,
  JudgeResult,
} from "../../domain/submissions/submission.model.js";

export type JudgeSubmission = (
  source: string,
  tests: readonly JudgeCase[],
) => Promise<JudgeResult>;
