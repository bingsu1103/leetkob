import type { JudgeResult } from "../../judging/domain/judge.model.js";

export type SubmissionStatus =
  | { id: string; status: "queued" | "running" }
  | { id: string; status: "judged"; result: JudgeResult };
