export type ClassStatus = "active" | "archived";
export type MemberRole = "ta" | "student";

export interface Term {
  id: string;
  name: string;
  status: ClassStatus;
}

export interface ClassSummary extends Term {
  termId: string;
}

export interface Member {
  id: string;
  username: string | null;
  displayName: string;
  role: MemberRole;
}

export interface RosterRow {
  line: number;
  username: string;
  status: "ready" | "duplicate" | "unknown-account" | "invalid";
  blocking: boolean;
}

export interface RosterPreview {
  previewId: string;
  rows: RosterRow[];
}

export interface RosterResult {
  inserted: number;
  skipped: number;
}
