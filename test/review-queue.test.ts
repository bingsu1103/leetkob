import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ConstraintDecision } from "../backend/src/constraints/application/constraint-checker.port.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

const constraint = { id: "C1", text: "Use merge sort.", deduction: 2 };
const source = "int main() {\n  return 0;\n}";
const statement = "Statement\0continued";
const violation: ConstraintDecision = {
  constraint: "C1",
  verdict: "violation",
  method: "model",
  evidence: [{ line: 2, text: "  return 0;" }],
};
const pass: ConstraintDecision = {
  ...violation,
  verdict: "pass",
  evidence: [],
};
const accepted = { verdict: "AC", tests: [] } as const;

let directory: string;
let filename: string;
let queue: SqliteSubmissionQueue;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-reviews-"));
  filename = join(directory, "reviews.sqlite");
  queue = new SqliteSubmissionQueue(filename);
});

afterEach(() => {
  queue.close();
  rmSync(directory, { recursive: true, force: true });
});

function enqueue(student: string, key = "first", labId = "lab-a") {
  return queue.enqueue(labId, student, key, source, [], [constraint], statement)
    .id;
}

function complete(decisions: readonly ConstraintDecision[], result = accepted) {
  const claim = queue.claim(0, 1000);
  if (!claim) throw new Error("Missing queued submission");
  expect(queue.complete(claim, result, decisions)).toBe(true);
  return claim;
}

const confirmed = {
  verdict: "violation",
  evidence: violation.evidence,
  reason: "The submitted code does not implement the required sort.",
  reviewedBy: "ta-a",
  reviewedAt: "2026-11-27T12:00:00.000Z",
} as const;

describe("persistent TA review queue", () => {
  it("tracks only each student's latest attempt, including an unjudged one", () => {
    const original = enqueue("student-a");
    expect(queue.reviews.countPending("lab-a")).toBe(1);
    complete([violation]);
    expect(queue.reviews.listReviews("lab-a")).toMatchObject([
      { submissionId: original, verdict: "violation", required: true },
    ]);

    const latest = enqueue("student-a", "second");
    expect(queue.reviews.listReviews("lab-a")).toEqual([]);
    expect(queue.reviews.countPending("lab-a")).toBe(1);
    expect(queue.reviews.findSubmission("lab-a", original)).toMatchObject({
      source,
      items: [{ required: false }],
    });
    const claim = queue.claim(0, 1000);
    if (!claim) throw new Error("Missing queued submission");
    expect(claim).toMatchObject({
      id: latest,
      labId: "lab-a",
      studentId: "student-a",
      statement,
    });
    queue.complete(claim, { verdict: "CE", tests: [] });
    expect(queue.reviews.countPending("lab-a")).toBe(0);
    expect(
      queue.reviews.listConfirmedDeductions("lab-a", original),
    ).toBeUndefined();
    expect(queue.reviews.listConfirmedDeductions("lab-a", latest)).toEqual([]);
  });

  it("selects exactly a rounded-up 10% of pass pairs per lab and keeps the sample after reopening", () => {
    queue.close();
    let seed = 42;
    queue = new SqliteSubmissionQueue(filename, () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed.toString(16).padStart(8, "0");
    });
    const submissions = Array.from({ length: 11 }, (_, index) => {
      const id = enqueue(`student-${index}`);
      complete([pass]);
      return id;
    });
    enqueue("student-other", "first", "lab-b");
    complete([pass]);

    const required = queue.reviews
      .listReviews("lab-a")
      .filter(({ required }) => required);
    expect(required.map(({ submissionId }) => submissionId)).toEqual(
      expect.arrayContaining([submissions[1], submissions[5]]),
    );
    expect(required).toHaveLength(2);
    expect(queue.reviews.countPending("lab-a")).toBe(2);
    expect(queue.reviews.countPending("lab-b")).toBe(1);
    queue.close();
    queue = new SqliteSubmissionQueue(filename);
    expect(
      queue.reviews.listReviews("lab-a").filter(({ required }) => required),
    ).toEqual(required);
  });

  it("stores the confirmed deduction once and keeps an audit of changes and retries", () => {
    const id = enqueue("student-a");
    complete([violation]);
    expect(queue.reviews.listConfirmedDeductions("lab-a", id)).toEqual([]);
    expect(
      queue.reviews.recordReview("lab-b", id, "C1", confirmed),
    ).toBeUndefined();
    expect(
      queue.reviews.recordReview("lab-a", id, "C1", confirmed),
    ).toMatchObject({ review: confirmed });
    expect(queue.reviews.countPending("lab-a")).toBe(0);
    expect(queue.reviews.listConfirmedDeductions("lab-a", id)).toEqual([
      {
        constraint: "C1",
        description: constraint.text,
        deduction: 2,
        evidence: violation.evidence,
        reason: confirmed.reason,
      },
    ]);
    queue.reviews.recordReview("lab-a", id, "C1", confirmed);
    queue.reviews.recordReview("lab-a", id, "C1", {
      ...confirmed,
      verdict: "pass",
      evidence: [],
      reason: "The review was corrected.",
    });
    expect(queue.reviews.listConfirmedDeductions("lab-a", id)).toEqual([]);

    const db = new DatabaseSync(filename, { readOnly: true });
    try {
      expect(
        db.prepare("SELECT COUNT(*) AS count FROM review_audit").get(),
      ).toEqual({ count: 2 });
    } finally {
      db.close();
    }
  });

  it("rejects a stale worker without modifying review rows", () => {
    const id = enqueue("student-a");
    const stale = queue.claim(0, 1000);
    const current = queue.claim(1000, 1000);
    if (!current || !stale) throw new Error("Expected both leases");
    expect(queue.complete(stale, accepted, [pass])).toBe(false);
    expect(queue.complete(current, accepted, [violation])).toBe(true);
    expect(queue.reviews.listReviews("lab-a")).toMatchObject([
      { submissionId: id, verdict: "violation", required: true },
    ]);
  });

  it("backfills completed constraint decisions already present in the PA3 database", () => {
    const judged = enqueue("student-a");
    complete([violation]);
    const queued = enqueue("student-b");
    queue.close();

    const previous = new DatabaseSync(filename);
    try {
      previous.exec(`
        DROP TABLE review_audit;
        DROP TABLE review_entries;
        DROP INDEX submissions_by_lab_student;
        ALTER TABLE submissions DROP COLUMN statement;
      `);
    } finally {
      previous.close();
    }
    queue = new SqliteSubmissionQueue(filename);

    expect(queue.reviews.listReviews("lab-a")).toMatchObject([
      { submissionId: judged, verdict: "violation", required: true },
    ]);
    expect(queue.reviews.countPending("lab-a")).toBe(2);
    expect(queue.claim(0, 1000)).toMatchObject({ id: queued, statement: "" });
  });
});
