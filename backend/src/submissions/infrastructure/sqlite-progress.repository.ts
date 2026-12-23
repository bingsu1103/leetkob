import type { DatabaseSync } from "node:sqlite";

import { memberAccounts } from "../../classes/infrastructure/member-accounts.query.js";
import type {
  ClassAttempt,
  ProgressRepository,
  StudentLabProgress,
} from "../application/read-progress.use-case.js";

const labColumns = `l.id AS labId, json_extract(l.record, '$.title') AS title,
  json_extract(l.record, '$.deadline') AS deadline,
  CASE WHEN json_extract(l.record, '$.publishedAt') IS NOT NULL THEN 'published'
    WHEN json_extract(l.record, '$.deadline') <= $now THEN 'closed' ELSE 'open' END AS status`;

// Late submissions are never stored, so the last row is the counted attempt.
const attempt = `COALESCE((
  SELECT CASE WHEN s.result IS NULL THEN 'pending'
    WHEN json_extract(s.result, '$.verdict') = 'AC' THEN 'accepted'
    ELSE 'not-accepted' END
  FROM submissions s WHERE s.lab_id = l.id AND s.student_id = m.user_id
  ORDER BY s.rowid DESC LIMIT 1
), 'missing')`;

const members = `FROM labs l JOIN lab_class_members m
  ON m.class_id = l.class_id AND m.role = 'student'`;

export class SqliteProgressRepository implements ProgressRepository {
  constructor(private readonly database: DatabaseSync) {}

  studentLabs(studentId: string, now: Date) {
    return this.database
      .prepare(
        `SELECT ${labColumns}, l.class_id AS classId, ${attempt} AS attempt
         ${members} WHERE m.user_id = $student ORDER BY deadline, l.id`,
      )
      .all({
        $student: studentId,
        $now: now.toISOString(),
      }) as unknown as StudentLabProgress[];
  }

  classLabs(classId: string, now: Date) {
    return this.database
      .prepare(
        `SELECT ${labColumns} FROM labs l WHERE l.class_id = $class ORDER BY deadline, l.id`,
      )
      .all({ $class: classId, $now: now.toISOString() }) as unknown as Omit<
      StudentLabProgress,
      "classId" | "attempt"
    >[];
  }

  classStudents(classId: string) {
    const { displayName, joins } = memberAccounts(this.database);
    return this.database
      .prepare(
        `SELECT m.user_id AS id, ${displayName} AS displayName
         FROM lab_class_members m ${joins}
         WHERE m.class_id = ? AND m.role = 'student' ORDER BY displayName, m.user_id`,
      )
      .all(classId) as unknown as { id: string; displayName: string }[];
  }

  classAttempts(classId: string) {
    return this.database
      .prepare(
        `SELECT m.user_id AS studentId, l.id AS labId, ${attempt} AS attempt
         ${members} WHERE l.class_id = ? ORDER BY m.user_id, l.id`,
      )
      .all(classId) as unknown as ClassAttempt[];
  }
}
