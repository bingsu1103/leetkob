import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { ApplicationError } from "../../shared/application/application.error.js";
import { SUBMISSION_LIMITS } from "../../submissions/domain/submission.policy.js";
import type {
  ClaimedPreflight,
  PreflightQueue,
  PreflightReceipt,
  PreflightReport,
  PreflightRequest,
  PreflightRun,
} from "../application/preflight-queue.port.js";
import type { JudgeCase } from "../domain/judge.model.js";

function fingerprint(request: PreflightRequest): string {
  return createHash("sha256").update(JSON.stringify(request)).digest("hex");
}

export class SqlitePreflightQueue implements PreflightQueue {
  private readonly database: DatabaseSync;

  constructor(filename: string) {
    if (filename !== ":memory:") {
      mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    }
    this.database = new DatabaseSync(filename);
    try {
      this.database.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS lab_preflight_runs (
          id TEXT PRIMARY KEY NOT NULL,
          draft_id TEXT NOT NULL,
          author_id TEXT NOT NULL,
          request_key TEXT NOT NULL,
          request_fingerprint TEXT NOT NULL,
          draft_version INTEGER NOT NULL,
          request TEXT,
          tests TEXT,
          report TEXT,
          claim_token TEXT,
          lease_until INTEGER,
          retry_after INTEGER,
          UNIQUE(draft_id, author_id, request_key)
        ) STRICT;
        CREATE INDEX IF NOT EXISTS lab_preflight_waiting ON lab_preflight_runs (author_id)
        WHERE report IS NULL;
        COMMIT;
      `);
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  close(): void {
    this.database.close();
  }

  findRequest(
    draftId: string,
    authorId: string,
    key: string,
    request: PreflightRequest,
  ): PreflightReceipt | undefined {
    const row = this.database
      .prepare(
        `
      SELECT id, request_fingerprint FROM lab_preflight_runs
      WHERE draft_id = ? AND author_id = ? AND request_key = ?
    `,
      )
      .get(draftId, authorId, key) as
      | { id: string; request_fingerprint: string }
      | undefined;
    return (
      row && {
        id: row.id,
        matches: row.request_fingerprint === fingerprint(request),
      }
    );
  }

  enqueue(
    draftId: string,
    authorId: string,
    key: string,
    request: PreflightRequest,
    tests: readonly JudgeCase[],
  ): PreflightReceipt {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const receipt = this.findRequest(draftId, authorId, key, request);
      if (receipt) {
        this.database.exec("COMMIT");
        return receipt;
      }
      if (this.limitReached(draftId, authorId))
        throw new ApplicationError("preflight-limit");

      const id = randomUUID();
      this.database
        .prepare(
          `
        INSERT INTO lab_preflight_runs
          (id, draft_id, author_id, request_key, request_fingerprint, draft_version, request, tests)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          id,
          draftId,
          authorId,
          key,
          fingerprint(request),
          request.draftVersion,
          JSON.stringify(request),
          JSON.stringify(tests),
        );
      this.database.exec("COMMIT");
      return { id, matches: true };
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  private limitReached(draftId: string, authorId: string): boolean {
    const count = (where: string, ...values: string[]) =>
      (
        this.database
          .prepare(
            `SELECT COUNT(*) AS count FROM lab_preflight_runs WHERE ${where}`,
          )
          .get(...values) as { count: number }
      ).count;
    const ownDraft = "draft_id = ? AND author_id = ?";
    return (
      count(ownDraft, draftId, authorId) >= SUBMISSION_LIMITS.attemptsPerLab ||
      count(`${ownDraft} AND report IS NULL`, draftId, authorId) >=
        SUBMISSION_LIMITS.waitingPerLab ||
      count("author_id = ? AND report IS NULL", authorId) >=
        SUBMISSION_LIMITS.waitingPerStudent ||
      count("report IS NULL") >= SUBMISSION_LIMITS.waitingTotal
    );
  }

  read(draftId: string, id: string, now: number): PreflightRun | undefined {
    const row = this.database
      .prepare(
        `
      SELECT draft_version, report, lease_until, retry_after FROM lab_preflight_runs
      WHERE draft_id = ? AND id = ?
    `,
      )
      .get(draftId, id) as
      | {
          draft_version: number;
          report: string | null;
          lease_until: number | null;
          retry_after: number | null;
        }
      | undefined;
    if (row === undefined) return undefined;

    const draftVersion = row.draft_version;
    if (row.report !== null) {
      return {
        draftVersion,
        status: "completed",
        report: JSON.parse(row.report) as PreflightReport,
      };
    }
    if (row.lease_until !== null) {
      return {
        draftVersion,
        status: row.lease_until > now ? "running" : "retrying",
      };
    }
    return {
      draftVersion,
      status: row.retry_after === null ? "queued" : "retrying",
    };
  }

  claim(now: number, leaseMs: number): ClaimedPreflight | undefined {
    const token = randomUUID();
    // Keep capacity available for student work when several workers share the database.
    const row = this.database
      .prepare(
        `
      UPDATE lab_preflight_runs SET claim_token = ?, lease_until = ?, retry_after = NULL
      WHERE rowid = (
        SELECT rowid FROM lab_preflight_runs
        WHERE report IS NULL AND (lease_until IS NULL OR lease_until <= ?)
        AND (retry_after IS NULL OR retry_after <= ?)
        ORDER BY rowid LIMIT 1
      ) AND NOT EXISTS (
        SELECT 1 FROM lab_preflight_runs WHERE report IS NULL AND lease_until > ?
      )
      RETURNING id, request, tests
    `,
      )
      .get(token, now + leaseMs, now, now, now) as
      | { id: string; request: string; tests: string }
      | undefined;
    return (
      row && {
        id: row.id,
        token,
        request: JSON.parse(row.request) as PreflightRequest,
        tests: JSON.parse(row.tests) as JudgeCase[],
      }
    );
  }

  renew(claim: ClaimedPreflight, now: number, leaseMs: number): boolean {
    const { changes } = this.database
      .prepare(
        `
      UPDATE lab_preflight_runs SET lease_until = ?
      WHERE id = ? AND claim_token = ? AND report IS NULL AND lease_until > ?
    `,
      )
      .run(now + leaseMs, claim.id, claim.token, now);
    return changes === 1;
  }

  complete(
    claim: ClaimedPreflight,
    report: PreflightReport,
    now: number,
  ): boolean {
    const { changes } = this.database
      .prepare(
        `
      UPDATE lab_preflight_runs
      SET report = ?, claim_token = NULL, lease_until = NULL, request = NULL, tests = NULL
      WHERE id = ? AND claim_token = ? AND report IS NULL AND lease_until > ?
    `,
      )
      .run(JSON.stringify(report), claim.id, claim.token, now);
    return changes === 1;
  }

  retry(claim: ClaimedPreflight, now: number, delayMs: number): boolean {
    const { changes } = this.database
      .prepare(
        `
      UPDATE lab_preflight_runs SET claim_token = NULL, lease_until = NULL, retry_after = ?
      WHERE id = ? AND claim_token = ? AND report IS NULL AND lease_until > ?
    `,
      )
      .run(now + delayMs, claim.id, claim.token, now);
    return changes === 1;
  }
}
