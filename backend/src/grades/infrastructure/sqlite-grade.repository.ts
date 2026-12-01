import type { DatabaseSync } from "node:sqlite";

import type { Lab } from "../../labs/domain/lab.model.js";
import { SqliteReviewRepository } from "../../reviews/infrastructure/sqlite-review.repository.js";
import type { GradeRepository } from "../application/grade-repository.port.js";
import type { Grade, GradeRevision } from "../domain/grade.model.js";

type Row = Omit<Grade, "deductions"> & { deductions: string };
const columns =
  "submission_id AS submissionId, class_id AS classId, lab_id AS labId, student_id AS studentId, score, revision, published_at AS publishedAt, deductions";
const gradeOf = (row: Row): Grade => ({
  ...row,
  deductions: JSON.parse(row.deductions) as Grade["deductions"],
});

export function createGradeTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS published_grades (
      submission_id TEXT PRIMARY KEY NOT NULL,
      class_id TEXT NOT NULL, lab_id TEXT NOT NULL, student_id TEXT NOT NULL,
      score REAL NOT NULL, revision INTEGER NOT NULL, published_at TEXT NOT NULL, deductions TEXT NOT NULL,
      UNIQUE(lab_id, student_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS published_grades_student ON published_grades(student_id, class_id, submission_id);
    CREATE INDEX IF NOT EXISTS published_grades_class ON published_grades(class_id, lab_id, submission_id);
    CREATE TABLE IF NOT EXISTS grade_revisions (
      submission_id TEXT NOT NULL REFERENCES published_grades(submission_id),
      revision INTEGER NOT NULL, previous_score REAL, score REAL NOT NULL, reason TEXT NOT NULL,
      decided_by TEXT NOT NULL, decided_at TEXT NOT NULL,
      PRIMARY KEY(submission_id, revision)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS app_outbox (
      id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, occurred_at TEXT NOT NULL,
      subject_id TEXT NOT NULL, class_id TEXT NOT NULL, recipient_id TEXT
    ) STRICT;
  `);
}

export function gradeCandidates(
  db: DatabaseSync,
  filter: { from: string; to: string; studentId?: string; classId?: string },
) {
  const window = 168 * 60 * 60_000;
  const from = new Date(Date.parse(filter.from) - window).toISOString();
  const to = new Date(Date.parse(filter.to) - window).toISOString();
  return (
    db
      .prepare(
        `
    SELECT ${columns} FROM published_grades WHERE published_at >= ? AND published_at <= ?
    AND (? IS NULL OR student_id = ?) AND (? IS NULL OR class_id = ?) AND deductions <> '[]'
  `,
      )
      .all(
        from,
        to,
        filter.studentId ?? null,
        filter.studentId ?? null,
        filter.classId ?? null,
        filter.classId ?? null,
      ) as unknown as Row[]
  ).map(gradeOf);
}

export class SqliteGradeRepository implements GradeRepository {
  constructor(private readonly db: DatabaseSync) {}

  read(submissionId: string): Grade | undefined {
    const row = this.db
      .prepare(
        `SELECT ${columns} FROM published_grades WHERE submission_id = ?`,
      )
      .get(submissionId) as Row | undefined;
    return row && gradeOf(row);
  }

  listForStudent(studentId: string, classId: string | null, cursor: string) {
    const rows = this.db
      .prepare(
        `
      SELECT ${columns} FROM published_grades p
      WHERE student_id = ? AND (? IS NULL OR class_id = ?) AND submission_id > ?
      AND EXISTS(SELECT 1 FROM lab_class_members m WHERE m.class_id = p.class_id AND m.user_id = p.student_id AND m.role = 'student')
      ORDER BY submission_id LIMIT 26
    `,
      )
      .all(studentId, classId, classId, cursor) as unknown as Row[];
    return rows.map(gradeOf);
  }

  listForClass(
    classId: string,
    labId: string | null,
    cursor: string,
    limit = 26,
  ) {
    const rows = this.db
      .prepare(
        `
      SELECT ${columns} FROM published_grades
      WHERE class_id = ? AND (? IS NULL OR lab_id = ?) AND submission_id > ?
      ORDER BY submission_id LIMIT ?
    `,
      )
      .all(classId, labId, labId, cursor, limit) as unknown as Row[];
    return rows.map(gradeOf);
  }

  studentName(studentId: string): string {
    if (
      !this.db
        .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'accounts'")
        .get()
    )
      return studentId;
    const account = this.db
      .prepare("SELECT display_name AS name FROM accounts WHERE id = ?")
      .get(studentId) as { name: string } | undefined;
    return account?.name ?? studentId;
  }

  history(submissionId: string) {
    return this.db
      .prepare(
        `
      SELECT revision, previous_score AS previousScore, score, reason, decided_at AS decidedAt
      FROM grade_revisions WHERE submission_id = ? ORDER BY revision
    `,
      )
      .all(submissionId) as unknown as GradeRevision[];
  }

  appealIds(submissionId: string, studentId: string): Record<string, string> {
    if (
      !this.db
        .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'appeals'")
        .get()
    )
      return {};
    const rows = this.db
      .prepare(
        "SELECT constraint_id AS constraintId, id FROM appeals WHERE submission_id = ? AND student_id = ?",
      )
      .all(submissionId, studentId) as { constraintId: string; id: string }[];
    return Object.fromEntries(
      rows.map(({ constraintId, id }) => [constraintId, id]),
    );
  }

  append(
    grade: Grade,
    adjustment: { reason: string; resolvedBy: string; resolvedAt: string },
  ): void {
    const previous = this.read(grade.submissionId);
    if (!previous || previous.revision + 1 !== grade.revision)
      throw new Error("Cannot append grade revision out of sequence");
    this.db
      .prepare(
        "UPDATE published_grades SET score = ?, revision = ?, deductions = ? WHERE submission_id = ?",
      )
      .run(
        grade.score,
        grade.revision,
        JSON.stringify(grade.deductions),
        grade.submissionId,
      );
    this.db
      .prepare("INSERT INTO grade_revisions VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(
        grade.submissionId,
        grade.revision,
        previous.score,
        grade.score,
        adjustment.reason,
        adjustment.resolvedBy,
        adjustment.resolvedAt,
      );
  }

  snapshot(lab: Lab, emitEvent: boolean): void {
    if (!lab.publishedAt || !lab.publishedBy)
      throw new Error("Invalid publication");
    const publishedAt = lab.publishedAt.toISOString();
    const current = this.db
      .prepare(
        `
      SELECT id, student_id AS studentId, json_extract(result, '$.verdict') AS verdict
      FROM submissions WHERE result IS NOT NULL AND rowid IN (
        SELECT MAX(rowid) FROM submissions WHERE lab_id = ? GROUP BY student_id
      )
    `,
      )
      .all(lab.id) as unknown as {
      id: string;
      studentId: string;
      verdict: string;
    }[];
    const reviews = new SqliteReviewRepository(this.db);
    for (const entry of current) {
      const deductions =
        entry.verdict === "AC"
          ? (reviews.listConfirmedDeductions(lab.id, entry.id) ?? [])
          : [];
      const score =
        entry.verdict === "AC"
          ? Math.max(
              0,
              10 -
                deductions.reduce((total, item) => total + item.deduction, 0),
            )
          : 0;
      const inserted = this.db
        .prepare(
          "INSERT INTO published_grades VALUES (?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT DO NOTHING",
        )
        .run(
          entry.id,
          lab.classId,
          lab.id,
          entry.studentId,
          score,
          publishedAt,
          JSON.stringify(deductions),
        );
      if (inserted.changes > 0) {
        this.db
          .prepare(
            "INSERT INTO grade_revisions VALUES (?, 1, NULL, ?, ?, ?, ?)",
          )
          .run(entry.id, score, "Công bố điểm", lab.publishedBy, publishedAt);
      }
    }
    if (emitEvent)
      this.db
        .prepare(
          "INSERT INTO app_outbox VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT DO NOTHING",
        )
        .run(
          "lab.published:" + lab.id,
          "lab.published",
          publishedAt,
          lab.id,
          lab.classId,
        );
  }

  backfill(): void {
    const records = this.db
      .prepare(
        `
      SELECT record FROM labs WHERE json_extract(record, '$.publishedAt') IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM published_grades WHERE lab_id = labs.id)
    `,
      )
      .all() as unknown as { record: string }[];
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const { record } of records) {
        const lab = JSON.parse(record) as Omit<
          Lab,
          "deadline" | "publishedAt"
        > & { deadline: string; publishedAt: string };
        this.snapshot(
          {
            ...lab,
            deadline: new Date(lab.deadline),
            publishedAt: new Date(lab.publishedAt),
          },
          false,
        );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  pendingJudge(labId: string): number {
    return (
      this.db
        .prepare(
          `
      SELECT COUNT(*) AS count FROM submissions WHERE result IS NULL AND rowid IN (
        SELECT MAX(rowid) FROM submissions WHERE lab_id = ? GROUP BY student_id
      )
    `,
        )
        .get(labId) as { count: number }
    ).count;
  }

  pendingRechecks(labId: string): number {
    return (
      this.db
        .prepare(
          `
      SELECT COUNT(*) AS count FROM rubric_recheck_jobs j
      WHERE lab_id = ? AND completed_at IS NULL AND version = (
        SELECT MAX(version) FROM lab_rubric_revisions WHERE lab_id = j.lab_id
      ) AND submission_id IN (
        SELECT id FROM submissions WHERE rowid IN (SELECT MAX(rowid) FROM submissions WHERE lab_id = ? GROUP BY student_id)
      )
    `,
        )
        .get(labId, labId) as { count: number }
    ).count;
  }
}
