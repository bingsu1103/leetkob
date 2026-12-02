import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  AppealListScope,
  AppealRepository,
} from "../application/appeal-repository.port.js";
import type {
  Appeal,
  AppealDecision,
  AppealGrade,
  AppealGradeAdjustment,
  AppealOutcome,
  AppealResolvedEvent,
  NewAppeal,
} from "../domain/appeal.model.js";

export interface SqliteAppealGradeAccess {
  findGrade(
    database: DatabaseSync,
    submissionId: string,
  ): AppealGrade | undefined;
  appendGradeRevision(
    database: DatabaseSync,
    grade: AppealGrade,
    adjustment: AppealGradeAdjustment,
  ): void;
  isClassMember(
    database: DatabaseSync,
    user: AuthenticatedUser,
    classId: string,
  ): boolean;
  appendResolvedEvent(database: DatabaseSync, event: AppealResolvedEvent): void;
}

export class SqliteAppealRepository implements AppealRepository {
  constructor(
    private readonly database: DatabaseSync,
    private readonly access: SqliteAppealGradeAccess,
  ) {
    this.database.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS appeals (
        id TEXT PRIMARY KEY NOT NULL,
        submission_id TEXT NOT NULL,
        constraint_id TEXT NOT NULL,
        class_id TEXT NOT NULL,
        student_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending', 'accepted', 'rejected')),
        version INTEGER NOT NULL CHECK (version >= 1),
        record TEXT NOT NULL,
        UNIQUE (submission_id, constraint_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS appeals_by_student ON appeals (student_id, id);
      CREATE INDEX IF NOT EXISTS appeals_by_class ON appeals (class_id, id);
      CREATE TABLE IF NOT EXISTS appeal_audit (
        appeal_id TEXT PRIMARY KEY NOT NULL REFERENCES appeals (id),
        decision TEXT NOT NULL CHECK (decision IN ('accepted', 'rejected')),
        reason TEXT NOT NULL,
        decided_by TEXT NOT NULL,
        decided_at TEXT NOT NULL,
        previous_score REAL NOT NULL,
        score REAL NOT NULL,
        grade_revision INTEGER NOT NULL
      ) STRICT;
    `);
  }

  transaction<T>(write: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.database.exec("ROLLBACK");
      } catch {
        // SQLite may already have rolled back the transaction on a write failure.
      }
      throw error;
    }
  }

  findGrade(submissionId: string) {
    return this.access.findGrade(this.database, submissionId);
  }

  isClassMember(user: AuthenticatedUser, classId: string) {
    return this.access.isClassMember(this.database, user, classId);
  }

  findByDeduction(submissionId: string, constraintId: string) {
    const row = this.database
      .prepare(
        "SELECT record FROM appeals WHERE submission_id = ? AND constraint_id = ?",
      )
      .get(submissionId, constraintId);
    return row && (JSON.parse(String(row.record)) as Appeal);
  }

  findById(id: string) {
    const row = this.database
      .prepare("SELECT record FROM appeals WHERE id = ?")
      .get(id);
    return row && (JSON.parse(String(row.record)) as Appeal);
  }

  insert(appeal: NewAppeal): Appeal {
    const record: Appeal = {
      ...appeal,
      id: randomUUID(),
      state: "pending",
      version: 1,
      decision: null,
    };
    this.database
      .prepare(
        `
      INSERT INTO appeals (id, submission_id, constraint_id, class_id, student_id, state, version, record)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        record.id,
        record.submissionId,
        record.constraintId,
        record.classId,
        record.studentId,
        record.state,
        record.version,
        JSON.stringify(record),
      );
    return record;
  }

  *list(scope: AppealListScope, cursor: string): Iterable<Appeal> {
    const rows =
      "studentId" in scope
        ? this.database
            .prepare(
              "SELECT record FROM appeals WHERE student_id = ? AND id > ? ORDER BY id",
            )
            .iterate(scope.studentId, cursor)
        : this.database
            .prepare(
              "SELECT record FROM appeals WHERE class_id = ? AND id > ? ORDER BY id",
            )
            .iterate(scope.classId, cursor);
    for (const row of rows) yield JSON.parse(String(row.record)) as Appeal;
  }

  saveDecision(
    appeal: Appeal,
    outcome: AppealOutcome,
    decision: AppealDecision,
  ) {
    const resolved: Appeal = {
      ...appeal,
      state: outcome,
      version: appeal.version + 1,
      decision,
    };
    const updated = this.database
      .prepare(
        `
      UPDATE appeals SET state = ?, version = ?, record = ?
      WHERE id = ? AND state = 'pending' AND version = ?
    `,
      )
      .run(
        outcome,
        resolved.version,
        JSON.stringify(resolved),
        appeal.id,
        appeal.version,
      );
    if (updated.changes !== 1) return undefined;
    this.database
      .prepare(
        `
      INSERT INTO appeal_audit (appeal_id, decision, reason, decided_by, decided_at, previous_score, score, grade_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        appeal.id,
        outcome,
        decision.reason,
        decision.decidedBy,
        decision.decidedAt,
        decision.previousScore,
        decision.score,
        decision.gradeRevision,
      );
    return resolved;
  }

  appendGradeRevision(grade: AppealGrade, adjustment: AppealGradeAdjustment) {
    this.access.appendGradeRevision(this.database, grade, adjustment);
  }

  appendResolvedEvent(event: AppealResolvedEvent) {
    this.access.appendResolvedEvent(this.database, event);
  }
}
