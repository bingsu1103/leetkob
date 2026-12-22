import type { OperationEvent } from "../../operations/domain/operations.model.js";
import {
  migrateTelemetry,
  recordEvent,
} from "../../operations/infrastructure/telemetry.adapter.js";
import type { LogEvent } from "../../operations/infrastructure/structured-log.adapter.js";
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
import { SqliteReviewRepository } from "../../reviews/infrastructure/sqlite-review.repository.js";
import {
  enqueueCurrentRubricRecheck,
  migrateRubricRechecks,
} from "../../judging/infrastructure/sqlite-rubric-recheck.adapter.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { SubmissionLimits } from "../domain/submission.policy.js";
import type { SubmissionStatus } from "../domain/submission.model.js";

export class SqliteSubmissionQueue implements SubmissionRepository, JudgeQueue {
  private readonly db: DatabaseSync;
  readonly reviews: SqliteReviewRepository;

  constructor(
    filename: string,
    drawSampleRank?: () => string,
    private readonly log?: LogEvent,
  ) {
    if (filename !== ":memory:") {
      mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(filename);
    this.reviews = new SqliteReviewRepository(this.db, drawSampleRank);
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
          statement TEXT NOT NULL DEFAULT '""',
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
      if (!columns.some((column) => column.name === "statement")) {
        this.db.exec(
          `ALTER TABLE submissions ADD COLUMN statement TEXT NOT NULL DEFAULT '""'`,
        );
      }
      if (!columns.some((column) => column.name === "claimed_at")) {
        this.db.exec("ALTER TABLE submissions ADD COLUMN claimed_at INTEGER");
      }
      if (!columns.some((column) => column.name === "submitted_at")) {
        this.db.exec("ALTER TABLE submissions ADD COLUMN submitted_at INTEGER");
      }
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS submissions_waiting ON submissions (lab_id, student_id) WHERE result IS NULL",
      );
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS submissions_student_lab ON submissions (student_id, lab_id)",
      );
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS submissions_submitted ON submissions (submitted_at)",
      );
      this.reviews.migrate();
      migrateRubricRechecks(this.db);
      if (!columns.some((column) => column.name === "claim_count")) {
        this.db.exec(
          "ALTER TABLE submissions ADD COLUMN claim_count INTEGER NOT NULL DEFAULT 0",
        );
      }
      migrateTelemetry(this.db);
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
    statement = "",
    limits?: SubmissionLimits,
    submittedAt?: number,
  ): { id: string; matches: boolean } {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (
        limits &&
        !this.findRequest(labId, studentId, key, source) &&
        this.limitReached(labId, studentId, limits)
      )
        throw new ApplicationError("submission-limit");
      const receipt = this.insert(
        labId,
        studentId,
        key,
        source,
        tests,
        constraints,
        statement,
        submittedAt,
      );
      this.db.exec("COMMIT");
      return receipt;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private limitReached(
    labId: string,
    studentId: string,
    limits: SubmissionLimits,
  ): boolean {
    const count = (where: string, ...values: string[]) =>
      (
        this.db
          .prepare(`SELECT COUNT(*) AS count FROM submissions WHERE ${where}`)
          .get(...values) as { count: number }
      ).count;
    const own = "lab_id = ? AND student_id = ?";
    return (
      count(own, labId, studentId) >= limits.attemptsPerLab ||
      count(`${own} AND result IS NULL`, labId, studentId) >=
        limits.waitingPerLab ||
      count("student_id = ? AND result IS NULL", studentId) >=
        limits.waitingPerStudent ||
      count("result IS NULL") >= limits.waitingTotal
    );
  }

  private insert(
    labId: string,
    studentId: string,
    key: string,
    source: string,
    tests: readonly JudgeCase[],
    constraints: readonly Constraint[],
    statement: string,
    submittedAt: number | undefined,
  ): { id: string; matches: boolean } {
    // JSON encoding preserves NULs, which node:sqlite truncates when reading TEXT.
    const encodedSource = JSON.stringify(source);
    const row = this.db
      .prepare(
        `
      INSERT INTO submissions (id, lab_id, student_id, request_key, source, tests, constraints, statement, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        JSON.stringify(statement),
        submittedAt ?? null,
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
      UPDATE submissions SET claim_token = ?, lease_until = ?, claimed_at = ?, claim_count = claim_count + 1
      WHERE rowid = (
        SELECT rowid FROM submissions s
        WHERE result IS NULL AND (lease_until IS NULL OR lease_until <= ?)
        -- Take turns: whoever was served longest ago goes next.
        ORDER BY (
          SELECT COALESCE(MAX(turn.claimed_at), -1) FROM submissions turn
          WHERE turn.lab_id = s.lab_id AND turn.student_id = s.student_id
        ), rowid LIMIT 1
      )
      RETURNING id, lab_id, student_id, source, tests, constraints, statement, claim_count, submitted_at
    `,
      )
      .get(token, now + leaseMs, now, now) as
      | {
          id: string;
          lab_id: string;
          student_id: string;
          source: string;
          tests: string;
          constraints: string;
          statement: string;
          claim_count: number;
          submitted_at: number | null;
        }
      | undefined;
    if (row)
      this.observe({
        kind: row.claim_count > 1 ? "judge.reclaimed" : "judge.claimed",
        traceId: row.id,
        requestId: null,
        durationMs:
          row.submitted_at === null
            ? null
            : Math.max(0, now - row.submitted_at),
        attributes: { labId: row.lab_id },
        occurredAt: new Date(now).toISOString(),
      });
    return (
      row && {
        id: row.id,
        token,
        labId: row.lab_id,
        studentId: row.student_id,
        statement: JSON.parse(row.statement) as string,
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
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const updated = this.db
        .prepare(
          `
      UPDATE submissions
      SET result = ?, constraint_decisions = ?, claim_token = NULL, lease_until = NULL,
          tests = '[]'
      WHERE id = ? AND claim_token = ? AND result IS NULL
      RETURNING constraints, claimed_at
    `,
        )
        .get(
          JSON.stringify(result),
          JSON.stringify(decisions),
          claim.id,
          claim.token,
        ) as { constraints: string; claimed_at: number | null } | undefined;
      if (updated) {
        this.reviews.saveDecisions(
          claim.id,
          result,
          JSON.parse(updated.constraints) as Constraint[],
          decisions,
        );
        enqueueCurrentRubricRecheck(this.db, claim.id);
        const finished = Date.now();
        this.observe({
          kind: "judge.completed",
          traceId: claim.id,
          requestId: null,
          occurredAt: new Date(finished).toISOString(),
          durationMs:
            updated.claimed_at === null
              ? null
              : Math.max(0, finished - updated.claimed_at),
          attributes: {
            outcome: result.verdict,
            ...(claim.labId ? { labId: claim.labId } : {}),
          },
        });
      }
      this.db.exec("COMMIT");
      return updated !== undefined;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private observe(event: OperationEvent): void {
    recordEvent(this.db, this.log, event);
  }
}
