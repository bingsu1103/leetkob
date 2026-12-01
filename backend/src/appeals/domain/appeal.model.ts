import type { PublishedDeduction } from "../../reviews/domain/review.model.js";

export type AppealOutcome = "accepted" | "rejected";
export type AppealState = "pending" | AppealOutcome;

export interface AppealGrade {
  submissionId: string;
  labId: string;
  classId: string;
  studentId: string;
  score: number;
  revision: number;
  publishedAt: string;
  deductions: readonly PublishedDeduction[];
}

export interface NewAppeal {
  submissionId: string;
  constraintId: string;
  labId: string;
  classId: string;
  studentId: string;
  deduction: PublishedDeduction;
  filedGradeRevision: number;
  reason: string;
  filedAt: string;
  appealDeadline: string;
}

export interface AppealDecision {
  reason: string;
  decidedBy: string;
  decidedAt: string;
  previousScore: number;
  score: number;
  gradeRevision: number;
}

export interface Appeal extends NewAppeal {
  id: string;
  state: AppealState;
  version: number;
  decision: AppealDecision | null;
}

export interface AppealGradeAdjustment {
  appealId: string;
  reason: string;
  resolvedBy: string;
  resolvedAt: string;
}

export interface AppealResolvedEvent {
  id: string;
  kind: "appeal.resolved";
  occurredAt: string;
  subjectId: string;
  classId: string;
  recipientId: string;
}
