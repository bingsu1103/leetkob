export type NotificationKind =
  | "lab.published"
  | "appeal.resolved"
  | "lab-deadline-reminder"
  | "appeal-deadline-reminder";

interface LabTarget {
  classId: string;
  labId: string;
}

export type NotificationTarget = LabTarget &
  (
    | { kind: "lab" }
    | { kind: "grade"; submissionId: string }
    | { kind: "appeal"; submissionId: string; appealId: string }
  );

export interface Notification {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  readAt: string | null;
  target: NotificationTarget | null;
}

export type CalendarMilestone = LabTarget & {
  id: string;
  title: string;
  dueAt: string;
} & (
    | { kind: "lab-deadline" }
    | { kind: "appeal-deadline"; submissionId: string }
  );

export interface CalendarRange {
  from: string;
  to: string;
  classId?: string;
}

export interface AppealGradeCandidate extends LabTarget {
  studentId: string;
  submissionId: string;
  publishedAt: string;
  deductions: readonly { constraint: string }[];
}

export const APPEAL_WINDOW_MS = 168 * 60 * 60 * 1000;
