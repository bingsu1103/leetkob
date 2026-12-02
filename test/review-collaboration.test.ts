import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const source = "int main() {\n  return 0;\n}";
const decision = {
  decision: "confirm",
  reason: "The requirement is unmet",
  lines: [2],
};
const clock = new Date("2026-12-01T12:00:00.000Z");
const rule = { id: "C1", text: "Use stable ordering", deduction: 2 };

describe("review collaboration", () => {
  let directory: string;
  let filename: string;
  let labs: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-review-collaboration-"));
    filename = join(directory, "judge.sqlite");
    labs = new SqliteLabRepository(filename);
    queue = new SqliteSubmissionQueue(filename);
    labs.seedLab({
      id: "lab-a",
      classId: "class-a",
      title: "Fixture",
      deadline: new Date(clock.getTime() - 1000),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
    for (const ta of ["ta-a", "ta-b"]) labs.assignTaToClass(ta, "class-a");
    labs.assignTaToClass("ta-other", "class-b");
    app = buildApp({
      store: labs,
      queue,
      reviews: queue.reviews,
      now: () => clock,
      logger: false,
    });
  });

  afterEach(async () => {
    await app?.close();
    queue?.close();
    labs?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function judged(
    studentId: string,
    verdict: "pass" | "violation" = "violation",
  ) {
    const { id } = queue.enqueue(
      "lab-a",
      studentId,
      `key-${studentId}`,
      source,
      [],
      [rule],
    );
    const claim = queue.claim(0, 60_000);
    if (!claim) throw new Error("No fixture to claim");
    queue.complete(claim, { verdict: "AC", tests: [] }, [
      { constraint: rule.id, verdict, method: "hard-rule", evidence: [] },
    ]);
    return id;
  }

  function put(url: string, payload: unknown, actor = "ta-a") {
    return app.inject({
      url,
      method: "PUT",
      headers: { authorization: `Bearer ta:${actor}` },
      payload,
    });
  }

  function audit(id: string) {
    const database = new DatabaseSync(filename, { readOnly: true });
    try {
      return database
        .prepare(
          "SELECT new_state FROM review_audit WHERE submission_id = ? ORDER BY id",
        )
        .all(id)
        .map(({ new_state }) => JSON.parse(String(new_state)) as unknown);
    } finally {
      database.close();
    }
  }

  it("assigns work only to a TA of the class and keeps required work pending", async () => {
    const submissionId = judged("student-one");
    const path = `/labs/lab-a/review-assignments/${submissionId}/C1`;

    expect(
      (await put(path, { assigneeId: "ta-other", expectedVersion: 1 }))
        .statusCode,
    ).toBe(404);
    expect(
      (await put(path, { assigneeId: "ta-b", expectedVersion: 1 }, "ta-other"))
        .statusCode,
    ).toBe(404);
    const assigned = await put(path, {
      assigneeId: "ta-b",
      expectedVersion: 1,
    });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json()).toEqual({
      submissionId,
      constraintId: "C1",
      assigneeId: "ta-b",
      version: 2,
    });
    expect(queue.reviews.countPending("lab-a")).toBe(1);
    expect(audit(submissionId)).toEqual([
      {
        assigneeId: "ta-b",
        version: 2,
        assignedBy: "ta-a",
        assignedAt: clock.toISOString(),
      },
    ]);

    const reopened = await put(
      path,
      { assigneeId: null, expectedVersion: 2 },
      "ta-b",
    );
    expect(reopened.json()).toMatchObject({ assigneeId: null, version: 3 });
    expect(
      (await put(path, { assigneeId: "ta-b", expectedVersion: 2 })).statusCode,
    ).toBe(409);
  });

  it("accepts one concurrent decision and reports the newer version on reload", async () => {
    const submissionId = judged("student-one");
    const path = `/labs/lab-a/reviews/${submissionId}/C1/decision`;

    const [first, second] = await Promise.all([
      put(path, { ...decision, expectedVersion: 1 }),
      put(
        path,
        {
          decision: "dismiss",
          reason: "I found the required ordering.",
          expectedVersion: 1,
        },
        "ta-b",
      ),
    ]);

    const results = [first, second].sort(
      (left, right) => left.statusCode - right.statusCode,
    );
    expect(results.map(({ statusCode }) => statusCode)).toEqual([200, 409]);
    const saved = results[0]?.json<{ version: number; review: unknown }>();
    expect(saved?.version).toBe(2);
    expect(results[1]?.json()).toMatchObject({
      type: expect.stringMatching(/stale-review$/) as unknown,
    });
    expect(audit(submissionId)).toEqual([saved?.review]);
    const reopened = await app.inject({
      url: `/labs/lab-a/reviews/${submissionId}`,
      headers: { authorization: "Bearer ta:ta-a" },
    });
    expect(reopened.json()).toMatchObject({
      items: [{ version: 2, assigneeId: null, review: saved?.review }],
    });
  });

  it("keeps the legacy response shape while invalidating an older conditional client", async () => {
    const submissionId = judged("student-one");
    const legacyPath = `/labs/lab-a/reviews/${submissionId}/C1`;

    expect(
      (
        await put(`${legacyPath}/decision`, {
          ...decision,
          lines: [99],
          expectedVersion: 1,
        })
      ).statusCode,
    ).toBe(400);
    const updated = await put(legacyPath, decision);
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).not.toHaveProperty("version");
    expect(updated.json()).not.toHaveProperty("assigneeId");
    const stale = await put(`${legacyPath}/decision`, {
      ...decision,
      expectedVersion: 1,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      type: expect.stringMatching(/stale-review$/) as unknown,
    });
  });

  it("can decide an unsampled pass and guards edits inside SQLite after Publish", async () => {
    judged("student-one", "pass");
    judged("student-two", "pass");
    const reviews = queue.reviews.listReviews("lab-a");
    const unsampled = reviews.find(({ required }) => !required);
    const sampled = reviews.find(({ required }) => required);
    if (!sampled || !unsampled)
      throw new Error("Expected one server-sampled pass");
    expect(queue.reviews.countPending("lab-a")).toBe(1);
    const optional = `/labs/lab-a/reviews/${unsampled.submissionId}/C1`;
    expect(
      (await put(`${optional}/decision`, { ...decision, expectedVersion: 1 }))
        .statusCode,
    ).toBe(200);
    expect(queue.reviews.countPending("lab-a")).toBe(1);
    expect(
      (
        await put(`/labs/lab-a/reviews/${sampled.submissionId}/C1/decision`, {
          decision: "dismiss",
          reason: "Reviewed manually",
          expectedVersion: 1,
        })
      ).statusCode,
    ).toBe(200);

    const published = await app.inject({
      url: "/labs/lab-a/publish",
      method: "POST",
      headers: { authorization: "Bearer ta:ta-a" },
    });
    expect(published.statusCode).toBe(200);
    expect(
      (await put(`${optional}/decision`, { ...decision, expectedVersion: 2 }))
        .statusCode,
    ).toBe(409);
    expect(() =>
      queue.reviews.recordReview("lab-a", unsampled.submissionId, "C1", {
        verdict: "pass",
        reason: "Late legacy decision",
        evidence: [],
        reviewedBy: "ta-a",
        reviewedAt: clock.toISOString(),
      }),
    ).toThrow("reviews-closed");
  });

  it("preserves legacy decisions during migration and rejects a stale write on a second connection", () => {
    const submissionId = judged("student-one");
    const legacy = {
      verdict: "violation" as const,
      evidence: [{ line: 2, text: "  return 0;" }],
      reason: "Persisted before versioning",
      reviewedBy: "ta-b",
      reviewedAt: clock.toISOString(),
    };
    queue.reviews.recordReview("lab-a", submissionId, "C1", legacy);
    queue.close();
    const previous = new DatabaseSync(filename);
    try {
      previous.exec(
        "ALTER TABLE review_entries DROP COLUMN version; ALTER TABLE review_entries DROP COLUMN assignee_id",
      );
    } finally {
      previous.close();
    }
    queue = new SqliteSubmissionQueue(filename);
    const second = new SqliteSubmissionQueue(filename);
    try {
      expect(
        second.reviews.findSubmission("lab-a", submissionId)?.items,
      ).toMatchObject([{ version: 1, assigneeId: null, review: legacy }]);
      expect(
        queue.reviews.assignReview("lab-a", submissionId, "C1", {
          assigneeId: "ta-a",
          assignedBy: "ta-b",
          assignedAt: clock.toISOString(),
          expectedVersion: 1,
        }),
      ).toMatchObject({ assigneeId: "ta-a", version: 2 });
      expect(() =>
        second.reviews.recordVersionedReview(
          "lab-a",
          submissionId,
          "C1",
          legacy,
          1,
        ),
      ).toThrow("stale-review");
      expect(
        second.reviews.findSubmission("lab-a", submissionId)?.items,
      ).toMatchObject([{ version: 2, assigneeId: "ta-a", review: legacy }]);
      expect(audit(submissionId)).toHaveLength(2);
    } finally {
      second.close();
    }
  });
});
