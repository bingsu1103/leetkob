import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { migrateClasses } from "../backend/src/bootstrap/sqlite-migrations.js";
import type { ConstraintDecision } from "../backend/src/constraints/application/constraint-checker.port.js";
import type { JudgeResult } from "../backend/src/judging/domain/judge.model.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { ReadReviewWorklist } from "../backend/src/reviews/application/read-review-worklist.use-case.js";
import { SqliteReviewWorklistRepository } from "../backend/src/reviews/infrastructure/sqlite-review-worklist.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const now = new Date("2026-12-01T00:00:00.000Z");
const deadline = new Date("2026-12-03T00:00:00.000Z");
const ta = { role: "ta", id: "ta-a" } as const;
const student = { role: "student", id: "student-a" } as const;
let directory: string;
let db: DatabaseSync;
let store: SqliteLabRepository;
let queue: SqliteSubmissionQueue;
let worklist: ReadReviewWorklist;
let request: number;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-worklist-"));
  const filename = join(directory, "worklist.sqlite");
  store = new SqliteLabRepository(filename);
  queue = new SqliteSubmissionQueue(filename);
  db = new DatabaseSync(filename);
  request = 0;
  for (const [id, classId] of [
    ["lab-a", "class-a"],
    ["lab-z", "class-a"],
    ["lab-b", "class-b"],
  ] as const) {
    store.seedLab({
      id,
      classId,
      title: id,
      deadline,
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
  }
  store.assignTaToClass(ta.id, "class-a");
  store.assignTaToClass("ta-outside", "class-b");
  for (const id of ["student-a", "student-b", "student-missing"])
    store.enrollStudent(id, "class-a");
  store.enrollStudent("student-outside", "class-b");
  migrateClasses(db);
  worklist = new ReadReviewWorklist(
    new SqliteReviewWorklistRepository(db),
    queue.reviews,
    () => now,
  );
});

afterEach(() => {
  db.close();
  queue.close();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

function submit(
  labId: string,
  studentId: string,
  verdict: JudgeResult["verdict"],
  proposals: { id: string; verdict: ConstraintDecision["verdict"] }[] = [],
) {
  const key = `request-${++request}`;
  const { id } = queue.enqueue(
    labId,
    studentId,
    key,
    "int main(){}",
    [],
    proposals.map(({ id }) => ({ id, text: `Rule ${id}`, deduction: 1 })),
  );
  const claim = queue.claim(now.getTime(), 60_000);
  if (!claim || claim.id !== id)
    throw new Error("Expected the enqueued synthetic attempt");
  queue.complete(
    claim,
    { verdict, tests: [] },
    proposals.map(({ id, verdict: proposed }) => ({
      constraint: id,
      verdict: proposed,
      method: "model",
      evidence: [],
    })),
  );
  return id;
}

describe("TA review worklist and submission overview", () => {
  it("filters latest review tasks to the assigned class and distinguishes unsure proposals", () => {
    submit("lab-a", "student-a", "AC", [{ id: "old", verdict: "violation" }]);
    submit("lab-a", "student-a", "WA");
    const latest = submit("lab-a", "student-b", "AC", [
      { id: "uncertain", verdict: "unsure" },
      { id: "hit", verdict: "violation" },
    ]);
    submit("lab-b", "student-outside", "AC", [
      { id: "secret", verdict: "unsure" },
    ]);
    const pending = worklist.tasks(ta, undefined, "pending");
    expect(pending.items).toEqual([
      {
        classId: "class-a",
        labId: "lab-a",
        submissionId: latest,
        constraintId: "hit",
        required: true,
        proposedVerdict: "violation",
        state: "pending",
        assigneeId: null,
        version: 1,
      },
      {
        classId: "class-a",
        labId: "lab-a",
        submissionId: latest,
        constraintId: "uncertain",
        required: true,
        proposedVerdict: "unsure",
        state: "unsure",
        assigneeId: null,
        version: 1,
      },
    ]);
    expect(worklist.tasks(ta, "class-a", "unsure").items).toMatchObject([
      { constraintId: "uncertain" },
    ]);
    expect(worklist.tasks(ta, "class-a", "reviewed").items).toEqual([]);
    expect(() => worklist.tasks(ta, "class-b")).toThrow(
      expect.objectContaining({ code: "ta-class-not-found" }),
    );
    expect(() => worklist.tasks(student)).toThrow(
      expect.objectContaining({ code: "ta-role-required" }),
    );
  });

  it("includes older and non-AC attempts while counting only current roster members", () => {
    const old = submit("lab-a", "student-a", "AC");
    const latest = submit("lab-a", "student-a", "WA");
    const second = submit("lab-a", "student-b", "AC");
    const overview = worklist.overview(ta, "lab-a");
    expect(overview).toEqual({
      items: [
        {
          submissionId: second,
          studentId: "student-b",
          status: "judged",
          verdict: "AC",
          counted: true,
        },
        {
          submissionId: latest,
          studentId: "student-a",
          status: "judged",
          verdict: "WA",
          counted: true,
        },
        {
          submissionId: old,
          studentId: "student-a",
          status: "judged",
          verdict: "AC",
          counted: false,
        },
      ],
      nextCursor: null,
      roster: { total: 3, submitted: 2, missing: 1 },
    });
    expect(
      worklist
        .overview(ta, "lab-a", "AC")
        .items.map(({ submissionId, counted }) => ({ submissionId, counted })),
    ).toEqual([
      { submissionId: second, counted: true },
      { submissionId: old, counted: false },
    ]);
    expect(() => worklist.overview(student, "lab-a")).toThrow(
      expect.objectContaining({ code: "ta-role-required" }),
    );
    expect(() => worklist.overview(ta, "lab-b")).toThrow(
      expect.objectContaining({ code: "ta-lab-not-found" }),
    );
  });

  it("keeps dashboard totals separate for awaiting judgment, review, and roster work", () => {
    submit("lab-a", "student-a", "AC", [{ id: "u", verdict: "unsure" }]);
    queue.enqueue("lab-a", "student-b", "pending", "int main(){}", []);
    const dashboard = worklist.dashboard(ta);
    expect(dashboard.classes).toEqual([{ id: "class-a", name: "class-a" }]);
    expect(dashboard.upcomingLabs.map(({ id }) => id)).toEqual([
      "lab-a",
      "lab-z",
    ]);
    expect(dashboard.countsByLab[0]).toMatchObject({
      labId: "lab-a",
      submitted: 2,
      missing: 1,
      attempts: 2,
      requiredPending: 1,
      unsure: 1,
      judgingPending: 1,
    });
    expect(dashboard.countsByLab[1]).toMatchObject({
      labId: "lab-z",
      submitted: 0,
      missing: 3,
      attempts: 0,
      requiredPending: 0,
      judgingPending: 0,
    });
  });

  it("paginates stable review keys across labs with the same deadline", () => {
    const proposals = Array.from({ length: 20 }, (_, index) => ({
      id: `c-${String(index).padStart(2, "0")}`,
      verdict: "violation" as const,
    }));
    submit("lab-z", "student-a", "AC", proposals);
    submit("lab-a", "student-a", "AC", proposals);
    const first = worklist.tasks(ta);
    expect(first.items).toHaveLength(25);
    expect(
      first.items.slice(0, 20).every(({ labId }) => labId === "lab-a"),
    ).toBe(true);
    expect(first.nextCursor).toBeTruthy();
    const second = worklist.tasks(ta, undefined, undefined, first.nextCursor);
    expect(second.items).toHaveLength(15);
    expect(second.nextCursor).toBeNull();
    expect(
      new Set(
        [...first.items, ...second.items].map(
          ({ labId, constraintId }) => `${labId}/${constraintId}`,
        ),
      ).size,
    ).toBe(40);
  });

  it("projects decisions, assignment, and version without exposing review evidence", () => {
    const submissionId = submit("lab-a", "student-a", "AC", [
      { id: "c", verdict: "unsure" },
    ]);
    queue.reviews.recordReview("lab-a", submissionId, "c", {
      verdict: "pass",
      evidence: [{ line: 1, text: "synthetic source" }],
      reason: "Synthetic reviewer note.",
      reviewedBy: ta.id,
      reviewedAt: now.toISOString(),
    });
    const columns = new Set(
      db
        .prepare("PRAGMA table_info(review_entries)")
        .all()
        .map(({ name }) => name),
    );
    if (!columns.has("assignee_id"))
      db.exec("ALTER TABLE review_entries ADD COLUMN assignee_id TEXT");
    if (!columns.has("version"))
      db.exec(
        "ALTER TABLE review_entries ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
      );
    db.prepare(
      "UPDATE review_entries SET assignee_id = ?, version = 3 WHERE submission_id = ?",
    ).run(ta.id, submissionId);
    expect(worklist.tasks(ta, undefined, "pending").items).toEqual([]);
    expect(worklist.tasks(ta, undefined, "reviewed").items).toEqual([
      {
        classId: "class-a",
        labId: "lab-a",
        submissionId,
        constraintId: "c",
        required: true,
        proposedVerdict: "unsure",
        state: "reviewed",
        assigneeId: ta.id,
        version: 3,
      },
    ]);
  });

  it("paginates attempts without exposing database row IDs", () => {
    const attempts = Array.from(
      { length: 26 },
      (_, index) =>
        queue.enqueue("lab-a", student.id, `many-${index}`, "int main(){}", [])
          .id,
    );
    const first = worklist.overview(ta, "lab-a");
    expect(first.items.map(({ submissionId }) => submissionId)).toEqual(
      attempts.slice(1).reverse(),
    );
    expect(first.items[0]).toMatchObject({
      status: "queued",
      verdict: null,
      counted: true,
    });
    expect(first.items.slice(1).every(({ counted }) => !counted)).toBe(true);
    expect(first.nextCursor).toBe(attempts[1]);
    const second = worklist.overview(ta, "lab-a", undefined, first.nextCursor);
    expect(second.items).toEqual([
      {
        submissionId: attempts[0],
        studentId: student.id,
        status: "queued",
        verdict: null,
        counted: false,
      },
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it("serves authorized projections from the three HTTP routes", async () => {
    const submissionId = submit("lab-a", "student-a", "AC", [
      { id: "c", verdict: "unsure" },
    ]);
    const app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      now: () => now,
      classDatabasePath: join(directory, "worklist.sqlite"),
    });
    try {
      const headers = { authorization: "Bearer ta:ta-a" };
      const responses = await Promise.all([
        app.inject({
          url: "/me/review-tasks?state=unsure&classId=class-a",
          headers,
        }),
        app.inject({
          url: "/labs/lab-a/submission-overview?verdict=AC",
          headers,
        }),
        app.inject({ url: "/me/ta-dashboard", headers }),
        app.inject({ url: "/me/review-tasks?classId=class-b", headers }),
        app.inject({ url: "/labs/lab-b/submission-overview", headers }),
        app.inject({
          url: "/labs/lab-a/submission-overview",
          headers: { authorization: "Bearer student:student-a" },
        }),
      ]);
      expect(responses.map((response) => response.statusCode)).toEqual([
        200, 200, 200, 404, 404, 403,
      ]);
      expect(responses[0]?.headers["cache-control"]).toBe("no-store");
      const bodies = responses.map((response) => response.json<unknown>());
      expect(bodies[0]).toMatchObject({
        items: [{ submissionId, constraintId: "c" }],
      });
      expect(bodies[1]).toMatchObject({
        items: [{ submissionId, counted: true }],
        roster: { missing: 2 },
      });
      expect(bodies[2]).toMatchObject({ classes: [{ id: "class-a" }] });
    } finally {
      await app.close();
    }
  });
});
