import type { Constraint } from "./hard-rules.js";
import type { JudgeCase } from "./submission.js";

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

export type PublicationOutcome =
  | { status: "published"; publication: Publication }
  | { status: "before-deadline" }
  | { status: "reviews-pending"; pendingReviewCount: number };

export function publishLab(
  lab: Lab,
  taId: string,
  now: Date,
): PublicationOutcome {
  if (lab.publishedAt === null) {
    if (now < lab.deadline) return { status: "before-deadline" };
    if (lab.pendingReviewCount > 0) {
      return {
        status: "reviews-pending",
        pendingReviewCount: lab.pendingReviewCount,
      };
    }
    lab.publishedAt = new Date(now.getTime());
    lab.publishedBy = taId;
  }
  if (lab.publishedBy === null) {
    throw new Error("Published lab is missing audit fields");
  }
  return {
    status: "published",

    publication: {
      publishedAt: new Date(lab.publishedAt.getTime()),
      publishedBy: lab.publishedBy,
    },
  };
}

export function submissionsClosed(lab: Lab, now: () => Date): boolean {
  return lab.publishedAt !== null || now() >= lab.deadline;
}
