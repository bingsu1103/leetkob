import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeCase } from "../../judging/domain/judge.model.js";

export interface Lab {
  id: string;
  classId: string;
  title: string;
  statement?: string;
  deadline: Date;
  pendingReviewCount: number;
  publishedAt: Date | null;
  publishedBy: string | null;
  tests?: readonly JudgeCase[];
  constraints?: readonly Constraint[];
}

export type NewLab = Omit<Lab, "id">;

export interface Publication {
  publishedAt: Date;
  publishedBy: string;
}
