import type { PublishedDeduction } from "../../reviews/domain/review.model.js";

export interface Grade {
  submissionId: string;
  classId: string;
  labId: string;
  studentId: string;
  score: number;
  revision: number;
  publishedAt: string;
  deductions: readonly PublishedDeduction[];
}

export interface GradeRevision {
  revision: number;
  previousScore: number | null;
  score: number;
  reason: string;
  decidedAt: string;
}

export interface PublicationReadiness {
  classId: string;
  deadline: string;
  countedPendingJudge: number;
  pendingReviews: number;
  pendingRechecks: number;
  canPublish: boolean;
  publishedAt: string | null;
}
