import type { Constraint } from "../constraints/constraint.model.js";
import type { JudgeCase } from "../submissions/submission.model.js";

export interface Lab {
  id: string;
  classId: string;
  title: string;
  deadline: Date;
  pendingReviewCount: number;
  publishedAt: Date | null;
  publishedBy: string | null;
  tests?: readonly JudgeCase[];
  constraints?: readonly Constraint[];
}

export interface Publication {
  publishedAt: Date;
  publishedBy: string;
}
