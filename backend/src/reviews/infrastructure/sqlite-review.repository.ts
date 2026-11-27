import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { ConstraintDecision } from "../../constraints/application/constraint-checker.port.js";
import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeResult } from "../../judging/domain/judge.model.js";
import type {
  ReviewItem,
  ReviewRepository,
  ReviewSubmission,
} from "../application/review-repository.port.js";
import type {
  HumanReview,
  PublishedDeduction,
} from "../domain/review.model.js";

interface ReviewRow {
  submission_id: string;
  constraint_json: string;
  decision_json: string;
  review_json: string | null;
  required: number;
}

const LATEST_AND_REQUIRED = `
  WITH latest AS (
    SELECT s.id, s.result FROM submissions s
    WHERE s.rowid IN (
      SELECT MAX(rowid) FROM submissions WHERE lab_id = ? GROUP BY student_id
    )
  ), pass_rank AS (
    SELECT entry.submission_id, entry.constraint_id,
           ROW_NUMBER() OVER (ORDER BY entry.sample_rank, entry.submission_id, entry.constraint_id) AS rank,
           COUNT(*) OVER () AS total
    FROM review_entries entry JOIN latest ON latest.id = entry.submission_id
    WHERE entry.verdict = 'pass'
  ), required_pairs AS (
    SELECT entry.submission_id, entry.constraint_id
    FROM review_entries entry JOIN latest ON latest.id = entry.submission_id
    WHERE entry.verdict <> 'pass'
    UNION ALL
    SELECT submission_id, constraint_id FROM pass_rank WHERE rank <= (total + 9) / 10
  )
`;

const ENTRY_PROJECTION = `
  SELECT entry.*, (required_pairs.submission_id IS NOT NULL) AS required
  FROM review_entries entry
`;

const REQUIRED_JOIN = `
  LEFT JOIN required_pairs USING (submission_id, constraint_id)
`;

function project(row: ReviewRow): ReviewItem {
  const decision = JSON.parse(row.decision_json) as ConstraintDecision;
  return {
    ...decision,
    submissionId: row.submission_id,
    constraint: JSON.parse(row.constraint_json) as Constraint,
    required: row.required === 1,
    ...(row.review_json === null
      ? {}
      : { review: JSON.parse(row.review_json) as HumanReview }),
  };
}

export class SqliteReviewRepository implements ReviewRepository {
  constructor(private readonly db: DatabaseSync) {}

  migrate(): void {
    if (
      this.db
        .prepare("SELECT name FROM sqlite_schema WHERE name = 'review_entries'")
        .get()
    )
      return;

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS submissions_by_lab_student ON submissions (lab_id, student_id);
      CREATE TABLE review_entries (
        submission_id TEXT NOT NULL REFERENCES submissions (id),
        constraint_id TEXT NOT NULL,
        constraint_json TEXT NOT NULL,
        verdict TEXT NOT NULL,
        decision_json TEXT NOT NULL,
        sample_rank TEXT NOT NULL,
        review_json TEXT,
        PRIMARY KEY (submission_id, constraint_id)
      ) STRICT;
      CREATE TABLE review_audit (
        id INTEGER PRIMARY KEY,
        submission_id TEXT NOT NULL,
        constraint_id TEXT NOT NULL,
        previous_state TEXT NOT NULL,
        new_state TEXT NOT NULL,
        FOREIGN KEY (submission_id, constraint_id)
          REFERENCES review_entries (submission_id, constraint_id)
      ) STRICT;
    `);

    const previous = this.db
      .prepare(
        `
      SELECT id, result, constraints, constraint_decisions FROM submissions
      WHERE result IS NOT NULL AND constraints <> '[]'
    `,
      )
      .iterate() as Iterable<{
      id: string;
      result: string;
      constraints: string;
      constraint_decisions: string;
    }>;
    for (const row of previous) {
      this.saveDecisions(
        row.id,
        JSON.parse(row.result) as JudgeResult,
        JSON.parse(row.constraints) as Constraint[],
        JSON.parse(row.constraint_decisions) as ConstraintDecision[],
      );
    }
  }

  saveDecisions(
    submissionId: string,
    result: JudgeResult,
    constraints: readonly Constraint[],
    decisions: readonly ConstraintDecision[],
  ): void {
    if (result.verdict !== "AC" || constraints.length === 0) return;
    const insert = this.db.prepare(`
      INSERT INTO review_entries
        (submission_id, constraint_id, constraint_json, verdict, decision_json, sample_rank)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const byConstraint = new Map(
      decisions.map((decision) => [decision.constraint, decision]),
    );
    for (const constraint of constraints) {
      const decision = byConstraint.get(constraint.id) ?? {
        constraint: constraint.id,
        verdict: "unsure",
        method: "model-unavailable",
        evidence: [],
      };
      insert.run(
        submissionId,
        constraint.id,
        JSON.stringify(constraint),
        decision.verdict,
        JSON.stringify(decision),
        randomUUID(),
      );
    }
  }

  listReviews(labId: string): ReviewItem[] {
    const rows = this.db
      .prepare(
        `
      ${LATEST_AND_REQUIRED}
      ${ENTRY_PROJECTION} JOIN latest ON latest.id = entry.submission_id
      ${REQUIRED_JOIN}
      ORDER BY required DESC, entry.submission_id, entry.constraint_id
    `,
      )
      .all(labId) as unknown as ReviewRow[];
    return rows.map(project);
  }

  findSubmission(
    labId: string,
    submissionId: string,
  ): ReviewSubmission | undefined {
    const row = this.db
      .prepare(
        `
      SELECT source FROM submissions WHERE lab_id = ? AND id = ? AND result IS NOT NULL
    `,
      )
      .get(labId, submissionId) as { source: string } | undefined;
    if (!row) return undefined;

    const items = this.db
      .prepare(
        `
      ${LATEST_AND_REQUIRED}
      ${ENTRY_PROJECTION} ${REQUIRED_JOIN}
      WHERE entry.submission_id = ? ORDER BY entry.constraint_id
    `,
      )
      .all(labId, submissionId) as unknown as ReviewRow[];
    return {
      source: JSON.parse(row.source) as string,
      items: items.map(project),
    };
  }

  countPending(labId: string): number {
    const row = this.db
      .prepare(
        `
      ${LATEST_AND_REQUIRED}
      SELECT
        (SELECT COUNT(*) FROM latest WHERE result IS NULL) +
        (SELECT COUNT(*) FROM review_entries JOIN required_pairs USING (submission_id, constraint_id)
         WHERE review_json IS NULL) AS count
    `,
      )
      .get(labId) as { count: number };
    return row.count;
  }

  recordReview(
    labId: string,
    submissionId: string,
    constraintId: string,
    review: HumanReview,
  ): ReviewItem | undefined {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const item = this.findSubmission(labId, submissionId)?.items.find(
        (entry) => entry.constraint.id === constraintId,
      );
      let updated = item;
      if (item && !this.sameDecision(item.review, review)) {
        const next = JSON.stringify(review);
        this.db
          .prepare(
            `
          UPDATE review_entries SET review_json = ? WHERE submission_id = ? AND constraint_id = ?
        `,
          )
          .run(next, submissionId, constraintId);
        this.db
          .prepare(
            `
          INSERT INTO review_audit (submission_id, constraint_id, previous_state, new_state)
          VALUES (?, ?, ?, ?)
        `,
          )
          .run(
            submissionId,
            constraintId,
            JSON.stringify(
              item.review ?? { verdict: item.verdict, evidence: item.evidence },
            ),
            next,
          );
        updated = { ...item, review };
      }
      this.db.exec("COMMIT");
      return updated;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listConfirmedDeductions(
    labId: string,
    submissionId: string,
  ): PublishedDeduction[] | undefined {
    const latest = this.db
      .prepare(
        `
      SELECT id FROM submissions s WHERE lab_id = ? AND id = ? AND result IS NOT NULL
        AND rowid = (SELECT MAX(rowid) FROM submissions WHERE lab_id = s.lab_id AND student_id = s.student_id)
    `,
      )
      .get(labId, submissionId);
    if (!latest) return undefined;

    const rows = this.db
      .prepare(
        `
      SELECT constraint_json, review_json FROM review_entries
      WHERE submission_id = ? AND json_extract(review_json, '$.verdict') = 'violation'
      ORDER BY constraint_id
    `,
      )
      .all(submissionId) as { constraint_json: string; review_json: string }[];
    return rows.map((row) => {
      const constraint = JSON.parse(row.constraint_json) as Constraint;
      const review = JSON.parse(row.review_json) as HumanReview;
      return {
        constraint: constraint.id,
        description: constraint.text,
        deduction: constraint.deduction,
        evidence: review.evidence,
        reason: review.reason,
      };
    });
  }

  private sameDecision(
    previous: HumanReview | undefined,
    next: HumanReview,
  ): boolean {
    return (
      previous?.verdict === next.verdict &&
      previous.reason === next.reason &&
      previous.reviewedBy === next.reviewedBy &&
      JSON.stringify(previous.evidence) === JSON.stringify(next.evidence)
    );
  }
}
