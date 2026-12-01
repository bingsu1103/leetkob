import type { DatabaseSync } from "node:sqlite";

import { reviewTaskKey } from "../application/read-review-worklist.use-case.js";
import type {
  OverviewSubmission,
  ReviewWorklistRepository,
  SubmissionStats,
  WorklistLab,
} from "../application/read-review-worklist.use-case.js";

const scopedLabs = `
  SELECT l.id, l.class_id AS classId, json_extract(l.record, '$.title') AS title,
    json_extract(l.record, '$.deadline') AS deadline, json_extract(l.record, '$.publishedAt') AS publishedAt
  FROM labs l JOIN lab_class_members m ON m.class_id = l.class_id
  WHERE m.user_id = ? AND m.role = 'ta'
`;

export class SqliteReviewWorklistRepository
  implements ReviewWorklistRepository
{
  constructor(private readonly db: DatabaseSync) {}

  classes(taId: string) {
    return this.db
      .prepare(
        `
      SELECT m.class_id AS id, COALESCE(c.name, m.class_id) AS name
      FROM lab_class_members m LEFT JOIN classroom_classes c ON c.id = m.class_id
      WHERE m.user_id = ? AND m.role = 'ta' ORDER BY m.class_id
    `,
      )
      .all(taId) as unknown as { id: string; name: string }[];
  }

  labs(taId: string, classId?: string) {
    return this.db
      .prepare(`${scopedLabs} AND (? IS NULL OR l.class_id = ?)`)
      .all(taId, classId ?? null, classId ?? null) as unknown as WorklistLab[];
  }

  lab(taId: string, labId: string) {
    return this.db.prepare(`${scopedLabs} AND l.id = ?`).get(taId, labId) as
      | WorklistLab
      | undefined;
  }

  collaboration(labId: string) {
    const columns = new Set(
      this.db
        .prepare("PRAGMA table_info(review_entries)")
        .all()
        .map(({ name }) => name),
    );
    const metadata = new Map<
      string,
      { assigneeId: string | null; version: number }
    >();
    if (!columns.has("version") || !columns.has("assignee_id")) return metadata;
    const rows = this.db
      .prepare(
        `
      SELECT r.submission_id AS submissionId, r.constraint_id AS constraintId, r.assignee_id AS assigneeId, r.version
      FROM review_entries r JOIN submissions s ON s.id = r.submission_id WHERE s.lab_id = ? AND r.active = 1
    `,
      )
      .all(labId) as unknown as {
      submissionId: string;
      constraintId: string;
      assigneeId: string | null;
      version: number;
    }[];
    for (const { submissionId, constraintId, assigneeId, version } of rows) {
      metadata.set(reviewTaskKey(submissionId, constraintId), {
        assigneeId,
        version,
      });
    }
    return metadata;
  }

  submissions(
    labId: string,
    verdict: string | null,
    cursor: string | null,
    limit: number,
  ) {
    const rows = this.db
      .prepare(
        `
      SELECT s.id AS submissionId, s.student_id AS studentId,
        CASE WHEN s.result IS NOT NULL THEN 'judged' WHEN s.claim_token IS NULL THEN 'queued' ELSE 'running' END AS status,
        json_extract(s.result, '$.verdict') AS verdict,
        NOT EXISTS (
          SELECT 1 FROM submissions later WHERE later.lab_id = s.lab_id AND later.student_id = s.student_id AND later.rowid > s.rowid
        ) AS counted
      FROM submissions s
      WHERE s.lab_id = ? AND (? IS NULL OR json_extract(s.result, '$.verdict') = ?)
        AND (? IS NULL OR s.rowid < (SELECT rowid FROM submissions WHERE id = ? AND lab_id = s.lab_id))
      ORDER BY s.rowid DESC LIMIT ?
    `,
      )
      .all(labId, verdict, verdict, cursor, cursor, limit) as unknown as (Omit<
      OverviewSubmission,
      "counted"
    > & { counted: number })[];
    return rows.map(({ counted, ...row }) => ({
      ...row,
      counted: counted === 1,
    }));
  }

  stats(lab: WorklistLab): SubmissionStats {
    const row = this.db
      .prepare(
        `
      WITH latest AS (
        SELECT MAX(rowid) AS row_id FROM submissions WHERE lab_id = ? GROUP BY student_id
      ), roster AS (
        SELECT COUNT(*) AS total, COUNT(CASE WHEN EXISTS (
          SELECT 1 FROM submissions s WHERE s.lab_id = ? AND s.student_id = m.user_id
        ) THEN 1 END) AS submitted
        FROM lab_class_members m WHERE m.class_id = ? AND m.role = 'student'
      )
      SELECT roster.*, (SELECT COUNT(*) FROM submissions WHERE lab_id = ?) AS attempts,
        (SELECT COUNT(*) FROM latest JOIN submissions s ON s.rowid = latest.row_id WHERE s.result IS NULL) AS judgingPending
      FROM roster
    `,
      )
      .get(lab.id, lab.id, lab.classId, lab.id) as Omit<
      SubmissionStats,
      "missing"
    >;
    return { ...row, missing: row.total - row.submitted };
  }
}
