import type { DatabaseSync } from "node:sqlite";

import type {
  MySubmissionSummary,
  SubmissionHistoryFilters,
  SubmissionHistoryPage,
  SubmissionHistoryRepository,
} from "../application/read-submission-history.use-case.js";

const PAGE_SIZE = 25;

interface HistoryRow
  extends Omit<MySubmissionSummary, "submittedAt" | "isCounted" | "verdict"> {
  submittedAt: number | null;
  isCounted: number;
  verdict: MySubmissionSummary["verdict"] | null;
}

export class SqliteSubmissionHistoryRepository
  implements SubmissionHistoryRepository
{
  constructor(private readonly database: DatabaseSync) {}

  list(
    studentId: string,
    filters: SubmissionHistoryFilters,
  ): SubmissionHistoryPage {
    // The grade projection uses insertion order, including when two timestamps match.
    // Recheck membership in the query as it can change after the lab access check.
    const rows = this.database
      .prepare(
        `
      WITH visible AS NOT MATERIALIZED (
        SELECT s.rowid AS sequence, s.id, s.lab_id AS labId,
          json_extract(l.record, '$.title') AS title,
          s.submitted_at AS submittedAt,
          CASE WHEN s.result IS NOT NULL THEN 'judged'
            WHEN s.claim_token IS NOT NULL THEN 'running'
            ELSE 'queued' END AS status,
          json_extract(s.result, '$.verdict') AS verdict
        FROM submissions s
        JOIN labs l ON l.id = s.lab_id
        JOIN lab_class_members m ON m.class_id = l.class_id
          AND m.user_id = s.student_id AND m.role = 'student'
        WHERE s.student_id = $student
          AND ($class IS NULL OR l.class_id = $class)
          AND ($lab IS NULL OR s.lab_id = $lab)
      )
      SELECT v.id, v.labId, v.title, v.submittedAt, v.status, v.verdict,
        v.sequence = (
          SELECT MAX(latest.rowid) FROM submissions latest
          WHERE latest.student_id = $student AND latest.lab_id = v.labId
        ) AS isCounted
      FROM visible v
      WHERE $cursor IS NULL OR v.sequence < (
        SELECT anchor.sequence FROM visible anchor WHERE anchor.id = $cursor
      )
      ORDER BY v.sequence DESC
      LIMIT $limit
    `,
      )
      .all({
        $student: studentId,
        $class: filters.classId ?? null,
        $lab: filters.labId ?? null,
        $cursor: filters.cursor ?? null,
        $limit: PAGE_SIZE + 1,
      }) as unknown as HistoryRow[];

    const items = rows.slice(0, PAGE_SIZE).map((row) => ({
      id: row.id,
      labId: row.labId,
      title: row.title,
      submittedAt:
        row.submittedAt === null
          ? null
          : new Date(row.submittedAt).toISOString(),
      status: row.status,
      ...(row.verdict ? { verdict: row.verdict } : {}),
      isCounted: row.isCounted === 1,
    }));
    return {
      items,
      nextCursor: rows.length > PAGE_SIZE ? (items.at(-1)?.id ?? null) : null,
    };
  }
}
