import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { ConstraintDecision } from "../../constraints/application/constraint-checker.port.js";
import type {
  ClaimedSubmission,
  JudgeQueue,
} from "../../judging/application/judge-queue.port.js";
import type { SubmissionRepository } from "../application/submission-repository.port.js";
import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type {
  JudgeCase,
  JudgeResult,
} from "../../judging/domain/judge.model.js";
import type { SubmissionStatus } from "../domain/submission.model.js";

export function openSubmissionQueue(): SqliteSubmissionQueue {
  return new SqliteSubmissionQueue(
    process.env.JUDGE_DB_PATH || "tmp/judge/submissions.sqlite",
  );
}

export class SqliteSubmissionQueue implements SubmissionRepository, JudgeQueue {
  private readonly db: DatabaseSync;

  constructor(filename: string) {
    if (filename !== ":memory:") {
      mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(filename);
    try {
      this.db.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS submissions (
          id TEXT PRIMARY KEY NOT NULL,
          lab_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          request_key TEXT NOT NULL,
          source TEXT NOT NULL,
          tests TEXT NOT NULL,
          claim_token TEXT,
          lease_until INTEGER,
          result TEXT,
          constraints TEXT NOT NULL DEFAULT '[]',
          constraint_decisions TEXT NOT NULL DEFAULT '[]',
          UNIQUE (lab_id, student_id, request_key)
        ) STRICT;
      `);
      const columns = this.db.prepare("PRAGMA table_info(submissions)").all();
      if (!columns.some((column) => column.name === "constraints")) {
        this.db.exec(
          "ALTER TABLE submissions ADD COLUMN constraints TEXT NOT NULL DEFAULT '[]'",
        );
      }
      if (!columns.some((column) => column.name === "constraint_decisions")) {
        this.db.exec(
          "ALTER TABLE submissions ADD COLUMN constraint_decisions TEXT NOT NULL DEFAULT '[]'",
        );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      // Closing the connection rolls back an unfinished migration.
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  findRequest(labId: string, studentId: string, key: string, source: string) {
    const row = this.db
      .prepare(
        `
      SELECT id, source FROM submissions
      WHERE lab_id = ? AND student_id = ? AND request_key = ?
    `,
      )
      .get(labId, studentId, key) as { id: string; source: string } | undefined;
    return (
      row && { id: row.id, matches: row.source === JSON.stringify(source) }
    );
  }

  enqueue(
    labId: string,
    studentId: string,
    key: string,
    source: string,
    tests: readonly JudgeCase[],
    constraints: readonly Constraint[] = [],
  ): { id: string; matches: boolean } {
    // JSON encoding preserves NULs, which node:sqlite truncates when reading TEXT.
    const encodedSource = JSON.stringify(source);
    const row = this.db
      .prepare(
        `
      INSERT INTO submissions (id, lab_id, student_id, request_key, source, tests, constraints)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (lab_id, student_id, request_key)
      DO UPDATE SET request_key = excluded.request_key
      RETURNING id, source
    `,
      )
      .get(
        randomUUID(),
        labId,
        studentId,
        key,
        encodedSource,
        JSON.stringify(tests),
        JSON.stringify(constraints),
      ) as {
      id: string;
      source: string;
    };
    return { id: row.id, matches: row.source === encodedSource };
  }

  read(
    id: string,
    studentId: string,
  ): (SubmissionStatus & { labId: string }) | undefined {
    const row = this.db
      .prepare(
        `
      SELECT lab_id, claim_token, result FROM submissions WHERE id = ? AND student_id = ?
    `,
      )
      .get(id, studentId) as
      | { lab_id: string; claim_token: string | null; result: string | null }
      | undefined;
    if (row === undefined) return undefined;
    if (row.result !== null) {
      return {
        id,
        labId: row.lab_id,
        status: "judged",
        result: JSON.parse(row.result) as JudgeResult,
      };
    }
    return {
      id,
      labId: row.lab_id,
      status: row.claim_token === null ? "queued" : "running",
    };
  }

  claim(now: number, leaseMs: number): ClaimedSubmission | undefined {
    const token = randomUUID();
    const row = this.db
      .prepare(
        `
      UPDATE submissions SET claim_token = ?, lease_until = ?
      WHERE rowid = (
        SELECT rowid FROM submissions
        WHERE result IS NULL AND (lease_until IS NULL OR lease_until <= ?)
        ORDER BY rowid LIMIT 1
      )
      RETURNING id, source, tests, constraints
    `,
      )
      .get(token, now + leaseMs, now) as
      | { id: string; source: string; tests: string; constraints: string }
      | undefined;
    return (
      row && {
        id: row.id,
        token,
        source: JSON.parse(row.source) as string,
        tests: JSON.parse(row.tests) as JudgeCase[],
        constraints: JSON.parse(row.constraints) as Constraint[],
      }
    );
  }

  renew(claim: ClaimedSubmission, leaseUntil: number): void {
    this.db
      .prepare(
        `
      UPDATE submissions SET lease_until = ?
      WHERE id = ? AND claim_token = ? AND result IS NULL
    `,
      )
      .run(leaseUntil, claim.id, claim.token);
  }

  complete(
    claim: ClaimedSubmission,
    result: JudgeResult,
    decisions: readonly ConstraintDecision[] = [],
  ): boolean {
    const updated = this.db
      .prepare(
        `
      UPDATE submissions
      SET result = ?, constraint_decisions = ?, claim_token = NULL, lease_until = NULL
      WHERE id = ? AND claim_token = ? AND result IS NULL
    `,
      )
      .run(
        JSON.stringify(result),
        JSON.stringify(decisions),
        claim.id,
        claim.token,
      );
    return updated.changes === 1;
  }
}
