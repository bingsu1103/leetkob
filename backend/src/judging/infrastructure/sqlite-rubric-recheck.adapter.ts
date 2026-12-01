import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { ConstraintDecision } from "../../constraints/application/constraint-checker.port.js";
import type {
  RubricConstraint,
  RubricRevision,
  RubricRevisionRepository,
  RubricUpdate,
} from "../../labs/application/rubric-revision.port.js";
import { SqliteReviewRepository } from "../../reviews/infrastructure/sqlite-review.repository.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type {
  ClaimedRubricRecheck,
  RubricRecheckQueue,
} from "../application/recheck-constraints.use-case.js";

interface StoredLab {
  constraints?: readonly RubricConstraint[];
  publishedAt: string | null;
  rubricVersion?: number;
}

interface LatestAttempt {
  lab_id: string;
  record: string;
  counted: number;
}

function tableExists(db: DatabaseSync, table: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?")
      .get(table) !== undefined
  );
}

export function migrateRubricRechecks(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lab_rubric_revisions (
      lab_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      revision_json TEXT NOT NULL,
      PRIMARY KEY (lab_id, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS rubric_recheck_jobs (
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      lab_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      constraints TEXT NOT NULL,
      claim_token TEXT,
      lease_until INTEGER,
      completed_at INTEGER,
      PRIMARY KEY (submission_id, version),
      FOREIGN KEY (lab_id, version) REFERENCES lab_rubric_revisions(lab_id, version)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS rubric_recheck_pending ON rubric_recheck_jobs (lab_id, version)
      WHERE completed_at IS NULL;
    CREATE TABLE IF NOT EXISTS review_entry_revisions (
      submission_id TEXT NOT NULL,
      constraint_id TEXT NOT NULL,
      archived_at_version INTEGER NOT NULL,
      constraint_json TEXT NOT NULL,
      decision_json TEXT NOT NULL,
      review_json TEXT,
      PRIMARY KEY (submission_id, constraint_id, archived_at_version),
      FOREIGN KEY (submission_id, constraint_id) REFERENCES review_entries(submission_id, constraint_id)
    ) STRICT;
  `);
}

function sameRule(
  left: RubricConstraint | undefined,
  right: RubricConstraint | undefined,
) {
  if (left === undefined || right === undefined) return left === right;
  return (
    left.id === right.id &&
    left.text === right.text &&
    left.deduction === right.deduction &&
    left.clarification === right.clarification
  );
}

function archiveReviews(
  db: DatabaseSync,
  version: number,
  constraintId: string,
  scope: "lab_id" | "id",
  scopeId: string,
) {
  const matching = `active = 1 AND constraint_id = ? AND submission_id IN (SELECT id FROM submissions WHERE ${scope} = ?)`;
  db.prepare(
    `
    INSERT INTO review_entry_revisions (submission_id, constraint_id, archived_at_version, constraint_json, decision_json, review_json)
    SELECT submission_id, constraint_id, ?, constraint_json, decision_json, review_json
    FROM review_entries WHERE ${matching}
  `,
  ).run(version, constraintId, scopeId);
  db.prepare(`UPDATE review_entries SET active = 0 WHERE ${matching}`).run(
    constraintId,
    scopeId,
  );
}

// Run within the transaction saving a normal judgment or a rubric revision.
export function enqueueCurrentRubricRecheck(
  db: DatabaseSync,
  submissionId: string,
): void {
  if (!tableExists(db, "labs")) return;
  const attempt = db
    .prepare(
      `
    SELECT s.lab_id, lab.record, s.rowid = (
      SELECT MAX(rowid) FROM submissions WHERE lab_id = s.lab_id AND student_id = s.student_id
    ) AS counted
    FROM submissions s JOIN labs lab ON lab.id = s.lab_id
    WHERE s.id = ? AND json_extract(s.result, '$.verdict') = 'AC'
      AND json_extract(lab.record, '$.rubricVersion') > 1
      AND json_extract(lab.record, '$.publishedAt') IS NULL
  `,
    )
    .get(submissionId) as LatestAttempt | undefined;
  if (attempt === undefined) return;

  const lab = JSON.parse(attempt.record) as StoredLab;
  const version = lab.rubricVersion ?? 1;
  const constraints = lab.constraints ?? [];
  const current = new Map(
    constraints.map((constraint) => [constraint.id, constraint]),
  );
  const active = db
    .prepare(
      `
    SELECT constraint_id, constraint_json FROM review_entries WHERE submission_id = ? AND active = 1
  `,
    )
    .all(submissionId) as { constraint_id: string; constraint_json: string }[];
  const matches = new Set<string>();
  for (const entry of active) {
    const previous = JSON.parse(entry.constraint_json) as RubricConstraint;
    if (sameRule(previous, current.get(entry.constraint_id)))
      matches.add(entry.constraint_id);
    else archiveReviews(db, version, entry.constraint_id, "id", submissionId);
  }
  const recheck = constraints.filter(({ id }) => !matches.has(id));
  if (attempt.counted !== 1 || recheck.length === 0) return;
  db.prepare(
    `
    INSERT INTO rubric_recheck_jobs (submission_id, lab_id, version, constraints)
    VALUES (?, ?, ?, ?) ON CONFLICT (submission_id, version) DO NOTHING
  `,
  ).run(submissionId, attempt.lab_id, version, JSON.stringify(recheck));
}

const CURRENT_JOB = `completed_at IS NULL
  AND version = (SELECT MAX(version) FROM lab_rubric_revisions WHERE lab_id = job.lab_id)
  AND EXISTS (
    SELECT 1 FROM submissions s JOIN labs lab ON lab.id = s.lab_id
    WHERE s.id = job.submission_id AND json_extract(lab.record, '$.publishedAt') IS NULL
    AND s.rowid = (SELECT MAX(rowid) FROM submissions WHERE lab_id = s.lab_id AND student_id = s.student_id)
  )`;

function initialRevision(
  labId: string,
  constraints: readonly RubricConstraint[],
): RubricRevision {
  return {
    labId,
    version: 1,
    changedAt: null,
    changedBy: null,
    reason: null,
    constraints,
  };
}

export class SqliteRubricRecheckQueue
  implements RubricRevisionRepository, RubricRecheckQueue
{
  private readonly database: DatabaseSync;
  private readonly reviews: SqliteReviewRepository;

  constructor(filename: string) {
    if (filename !== ":memory:")
      mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    this.database = new DatabaseSync(filename);
    this.reviews = new SqliteReviewRepository(this.database);
    try {
      this.database.exec(
        "PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; BEGIN IMMEDIATE",
      );
      migrateRubricRechecks(this.database);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  close(): void {
    this.database.close();
  }

  history(labId: string): readonly RubricRevision[] {
    const row = this.database
      .prepare(
        `
      SELECT record, (
        SELECT json_group_array(json(revision_json) ORDER BY version)
        FROM lab_rubric_revisions WHERE lab_id = lab.id
      ) AS revisions
      FROM labs lab WHERE id = ?
    `,
      )
      .get(labId) as { record: string; revisions: string } | undefined;
    if (row === undefined) return [];
    const revisions = JSON.parse(row.revisions) as RubricRevision[];
    if (revisions.length > 0) return revisions;
    const { constraints } = JSON.parse(row.record) as StoredLab;
    return [initialRevision(labId, constraints ?? [])];
  }

  revise(labId: string, update: RubricUpdate): RubricRevision {
    const db = this.database;
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db
        .prepare(
          `
        SELECT lab.record FROM labs lab
        JOIN lab_class_members member ON member.class_id = lab.class_id AND member.role = 'ta'
        WHERE lab.id = ? AND member.user_id = ?
      `,
        )
        .get(labId, update.changedBy) as { record: string } | undefined;
      if (row === undefined) throw new ApplicationError("ta-lab-not-found");
      const lab = JSON.parse(row.record) as StoredLab;
      if (lab.publishedAt !== null)
        throw new ApplicationError("reviews-closed");
      const currentVersion = lab.rubricVersion ?? 1;
      if (currentVersion !== update.expectedVersion)
        throw new ApplicationError("rubric-version-conflict");
      const previous = lab.constraints ?? [];
      const constraints = update.apply(previous);
      const version = currentVersion + 1;
      const revision: RubricRevision = {
        labId,
        version,
        changedAt: update.changedAt,
        changedBy: update.changedBy,
        reason: update.reason,
        constraints,
      };
      const save = db.prepare(
        "INSERT INTO lab_rubric_revisions (lab_id, version, revision_json) VALUES (?, ?, ?)",
      );
      if (currentVersion === 1)
        save.run(labId, 1, JSON.stringify(initialRevision(labId, previous)));
      save.run(labId, version, JSON.stringify(revision));

      db.prepare(
        "UPDATE labs SET record = json_set(record, '$.constraints', json(?), '$.rubricVersion', ?) WHERE id = ?",
      ).run(JSON.stringify(constraints), version, labId);

      const byId = new Map(
        constraints.map((constraint) => [constraint.id, constraint]),
      );
      for (const rule of previous) {
        if (!sameRule(rule, byId.get(rule.id)))
          archiveReviews(db, version, rule.id, "lab_id", labId);
      }
      const latest = db
        .prepare(
          `
        SELECT id FROM submissions WHERE rowid IN (
          SELECT MAX(rowid) FROM submissions WHERE lab_id = ? GROUP BY student_id
        ) AND json_extract(result, '$.verdict') = 'AC'
      `,
        )
        .all(labId) as { id: string }[];
      for (const { id } of latest) enqueueCurrentRubricRecheck(db, id);

      db.exec("COMMIT");
      return revision;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  claim(now: number, leaseMs: number): ClaimedRubricRecheck | undefined {
    if (!tableExists(this.database, "labs")) return undefined;
    const token = randomUUID();
    const row = this.database
      .prepare(
        `
      UPDATE rubric_recheck_jobs SET claim_token = ?, lease_until = ?
      WHERE rowid = (
        SELECT job.rowid FROM rubric_recheck_jobs job
        WHERE ${CURRENT_JOB} AND (lease_until IS NULL OR lease_until <= ?)
        ORDER BY job.rowid LIMIT 1
      )
      RETURNING submission_id, lab_id, version, constraints,
        (SELECT source FROM submissions s WHERE s.id = submission_id) AS source,
        (SELECT statement FROM submissions s WHERE s.id = submission_id) AS statement,
        (SELECT student_id FROM submissions s WHERE s.id = submission_id) AS student_id
    `,
      )
      .get(token, now + leaseMs, now) as
      | {
          submission_id: string;
          lab_id: string;
          version: number;
          constraints: string;
          source: string;
          statement: string;
          student_id: string;
        }
      | undefined;
    return (
      row && {
        token,
        labId: row.lab_id,
        submissionId: row.submission_id,
        version: row.version,
        studentId: row.student_id,
        source: JSON.parse(row.source) as string,
        statement: JSON.parse(row.statement) as string,
        constraints: JSON.parse(row.constraints) as RubricConstraint[],
      }
    );
  }

  renew(claim: ClaimedRubricRecheck, now: number, leaseMs: number): boolean {
    const { changes } = this.database
      .prepare(
        `
      UPDATE rubric_recheck_jobs AS job SET lease_until = ?
      WHERE submission_id = ? AND version = ? AND claim_token = ? AND lease_until > ? AND ${CURRENT_JOB}
    `,
      )
      .run(now + leaseMs, claim.submissionId, claim.version, claim.token, now);
    return changes === 1;
  }

  complete(
    claim: ClaimedRubricRecheck,
    decisions: readonly ConstraintDecision[],
    now: number,
  ): boolean {
    const db = this.database;
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db
        .prepare(
          `
        UPDATE rubric_recheck_jobs AS job SET completed_at = ?, claim_token = NULL, lease_until = NULL
        WHERE submission_id = ? AND version = ? AND claim_token = ? AND lease_until > ? AND ${CURRENT_JOB}
        RETURNING constraints
      `,
        )
        .get(now, claim.submissionId, claim.version, claim.token, now) as
        | { constraints: string }
        | undefined;
      if (row) {
        this.reviews.saveDecisions(
          claim.submissionId,
          { verdict: "AC", tests: [] },
          JSON.parse(row.constraints) as RubricConstraint[],
          decisions,
        );
      }
      db.exec("COMMIT");
      return row !== undefined;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
