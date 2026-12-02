import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type {
  CheckConstraints,
  ConstraintDecision,
} from "../backend/src/constraints/application/constraint-checker.port.js";
import { recheckNextConstraints } from "../backend/src/judging/application/recheck-constraints.use-case.js";
import { SqliteRubricRecheckQueue } from "../backend/src/judging/infrastructure/sqlite-rubric-recheck.adapter.js";
import { RubricRevisionService } from "../backend/src/labs/application/revise-lab-rubric.use-case.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const staff = { id: "ta-fixture", role: "ta" } as const;
const student = { id: "student-fixture", role: "student" } as const;
const source = "sample source from the test";
const currentTime = Date.parse("2026-12-01T12:00:00.000Z");
const original = { id: "C1", text: "Use a stable ordering", deduction: 3 };
const changed = { ...original, deduction: 2 };
const violation: ConstraintDecision = {
  constraint: "C1",
  verdict: "violation",
  method: "hard-rule",
  evidence: [{ line: 1, text: source }],
};
const decrease = {
  expectedVersion: 1,
  changes: [{ constraintId: "C1", deduction: 2 }],
  reason: "Lower the deduction",
};

describe("rubric revisions", () => {
  let directory: string;
  let database: DatabaseSync;
  let labs: SqliteLabRepository;
  let submissions: SqliteSubmissionQueue;
  let rechecks: SqliteRubricRecheckQueue;
  let service: RubricRevisionService;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-rubric-test-"));
    const filename = join(directory, "judge.sqlite");
    labs = new SqliteLabRepository(filename);
    submissions = new SqliteSubmissionQueue(filename);
    rechecks = new SqliteRubricRecheckQueue(filename);
    database = new DatabaseSync(filename);
    service = new RubricRevisionService(
      labs,
      rechecks,
      () => new Date(currentTime),
    );
    labs.seedLab({
      id: "lab-a",
      classId: "class-a",
      title: "Fixture",
      statement: "Fixture statement for the checker",
      deadline: new Date(currentTime - 1000),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
      constraints: [original],
    });
    labs.assignTaToClass(staff.id, "class-a");
    labs.enrollStudent(student.id, "class-a");
  });

  afterEach(() => {
    database?.close();
    rechecks?.close();
    submissions?.close();
    labs?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function enqueue(key: string) {
    const definition = labs.findLab("lab-a");
    return submissions.enqueue(
      "lab-a",
      student.id,
      key,
      source,
      [],
      definition?.constraints,
      definition?.statement,
    ).id;
  }

  function accept(id: string) {
    const claim = submissions.claim(currentTime, 60_000);
    expect(claim?.id).toBe(id);
    if (!claim) throw new Error("Expected a fixture to be queued");
    expect(
      submissions.complete(claim, { verdict: "AC", tests: [] }, [violation]),
    ).toBe(true);
  }

  it("rechecks the counted AC against the changed rubric before any fresh human deduction", async () => {
    const id = enqueue("first");
    accept(id);
    submissions.reviews.recordReview("lab-a", id, "C1", {
      verdict: "violation",
      evidence: [{ line: 1, text: source }],
      reason: "Private original decision",
      reviewedAt: new Date(currentTime - 1000).toISOString(),
      reviewedBy: staff.id,
    });
    expect(submissions.reviews.countPending("lab-a")).toBe(0);

    const revision = service.revise(staff, "lab-a", decrease);

    expect(revision).toEqual({
      labId: "lab-a",
      version: 2,
      changedAt: new Date(currentTime).toISOString(),
      changedBy: staff.id,
      reason: "Lower the deduction",
      constraints: [changed],
    });
    expect(labs.findLab("lab-a")?.constraints).toEqual([changed]);
    expect(
      database
        .prepare("SELECT constraints FROM submissions WHERE id = ?")
        .get(id),
    ).toEqual({ constraints: JSON.stringify([original]) });
    expect(submissions.reviews.listConfirmedDeductions("lab-a", id)).toEqual(
      [],
    );
    expect(submissions.reviews.listReviews("lab-a")).toEqual([]);
    expect(submissions.reviews.countPending("lab-a")).toBe(1);
    expect(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM review_entry_revisions WHERE submission_id = ?",
        )
        .get(id),
    ).toEqual({ count: 1 });

    let calls = 0;
    const check: CheckConstraints = (receivedSource, constraints, context) => {
      calls += 1;
      expect(receivedSource).toBe(source);
      expect(constraints).toEqual([changed]);
      expect(context).toEqual({
        labId: "lab-a",
        submissionId: id,
        statement: "Fixture statement for the checker",
        identities: [student.id],
      });
      return Promise.resolve([violation]);
    };
    await expect(
      recheckNextConstraints(rechecks, check, () => currentTime),
    ).resolves.toBe(true);
    expect(submissions.reviews.listReviews("lab-a")).toMatchObject([
      { constraint: changed, verdict: "violation", required: true },
    ]);
    expect(submissions.reviews.listConfirmedDeductions("lab-a", id)).toEqual(
      [],
    );
    expect(submissions.reviews.countPending("lab-a")).toBe(1);
    await expect(
      recheckNextConstraints(rechecks, check, () => currentTime),
    ).resolves.toBe(false);
    expect(calls).toBe(1);
  });

  it("publishes revision history to members without exposing private review state", () => {
    service.revise(staff, "lab-a", decrease);
    service.revise(staff, "lab-a", {
      expectedVersion: 2,
      changes: [
        {
          constraintId: "C1",
          clarification: "Equal entries keep their relative order.",
        },
      ],
      reason: "Explain ties",
    });

    expect(service.history(student, "lab-a")).toEqual({
      items: [
        {
          labId: "lab-a",
          version: 1,
          changedAt: null,
          changedBy: null,
          reason: null,
          constraints: [original],
        },
        {
          labId: "lab-a",
          version: 2,
          changedAt: new Date(currentTime).toISOString(),
          changedBy: staff.id,
          reason: "Lower the deduction",
          constraints: [changed],
        },
        {
          labId: "lab-a",
          version: 3,
          changedAt: new Date(currentTime).toISOString(),
          changedBy: staff.id,
          reason: "Explain ties",
          constraints: [
            {
              ...changed,
              clarification: "Equal entries keep their relative order.",
            },
          ],
        },
      ],
    });
    expect(() =>
      service.history({ ...student, id: "other-class" }, "lab-a"),
    ).toThrow("student-lab-not-found");
    expect(() => service.revise(student, "lab-a", decrease)).toThrow(
      "ta-role-required",
    );
  });

  it("blocks added constraints, increases, changed canonical wording and stale versions", () => {
    const reviseWith = (changes: unknown) =>
      service.revise(staff, "lab-a", { ...decrease, changes });

    expect(() => reviseWith([{ constraintId: "C1", deduction: 4 }])).toThrow(
      "rubric-change-not-allowed",
    );
    expect(() => reviseWith([{ constraintId: "C2", deduction: 1 }])).toThrow(
      "rubric-change-not-allowed",
    );
    expect(() =>
      reviseWith([{ constraintId: "C1", text: "A new rule" }]),
    ).toThrow("invalid-rubric-revision");
    service.revise(staff, "lab-a", decrease);
    expect(() => service.revise(staff, "lab-a", decrease)).toThrow(
      "rubric-version-conflict",
    );
    expect(labs.findLab("lab-a")?.constraints).toEqual([changed]);
  });

  it("discards old claims when a newer revision removes the only pending constraint", () => {
    const id = enqueue("first");
    accept(id);
    service.revise(staff, "lab-a", decrease);
    const old = rechecks.claim(currentTime, 60_000);
    expect(old).toMatchObject({ submissionId: id, version: 2 });
    if (!old) throw new Error("Expected a revision claim");

    service.revise(staff, "lab-a", {
      expectedVersion: 2,
      changes: [{ constraintId: "C1", remove: true }],
      reason: "Remove the rule",
    });

    expect(rechecks.complete(old, [violation], currentTime)).toBe(false);
    expect(rechecks.claim(currentTime, 60_000)).toBeUndefined();
    expect(submissions.reviews.listReviews("lab-a")).toEqual([]);
    expect(submissions.reviews.countPending("lab-a")).toBe(0);
    expect(labs.findLab("lab-a")?.constraints).toEqual([]);
    expect(labs.publish("lab-a", staff.id, new Date(currentTime)).status).toBe(
      "published",
    );
    expect(() =>
      service.revise(staff, "lab-a", { ...decrease, expectedVersion: 3 }),
    ).toThrow("reviews-closed");
  });

  it("rechecks a late result for its original snapshot only when it is still counted", () => {
    const older = enqueue("older");
    const latest = enqueue("latest");
    service.revise(staff, "lab-a", decrease);

    accept(older);
    expect(rechecks.claim(currentTime, 60_000)).toBeUndefined();
    accept(latest);

    const claimed = rechecks.claim(currentTime, 60_000);
    expect(claimed).toMatchObject({
      submissionId: latest,
      version: 2,
      constraints: [changed],
    });
    if (!claimed)
      throw new Error("Expected the counted submission to be queued");
    const replacement = enqueue("after-edit");
    expect(rechecks.complete(claimed, [violation], currentTime)).toBe(false);
    accept(replacement);
    expect(rechecks.claim(currentTime, 60_000)).toBeUndefined();
  });

  it("carries still-pending rules into a newer revision and rejects expired leases", () => {
    const other = { id: "C2", text: "Return a sorted result", deduction: 2 };
    database
      .prepare(
        "UPDATE labs SET record = json_set(record, '$.constraints', json(?)) WHERE id = ?",
      )
      .run(JSON.stringify([original, other]), "lab-a");
    const id = enqueue("one-recheck");
    accept(id);
    service.revise(staff, "lab-a", decrease);
    const old = rechecks.claim(currentTime, 100);
    if (!old) throw new Error("Expected an initial recheck claim");

    service.revise(staff, "lab-a", {
      expectedVersion: 2,
      changes: [{ constraintId: "C2", deduction: 1 }],
      reason: "Lower the second deduction",
    });

    expect(rechecks.complete(old, [violation], currentTime)).toBe(false);
    const next = rechecks.claim(currentTime, 100);
    expect(next).toMatchObject({
      submissionId: id,
      version: 3,
      constraints: [changed, { ...other, deduction: 1 }],
    });
    if (!next) throw new Error("Expected an updated recheck claim");
    expect(rechecks.renew(next, currentTime + 50, 100)).toBe(true);
    expect(rechecks.claim(currentTime + 149, 100)).toBeUndefined();
    expect(rechecks.complete(next, [violation], currentTime + 150)).toBe(false);
    const reclaimed = rechecks.claim(currentTime + 150, 100);
    expect(reclaimed).toMatchObject({ submissionId: id, version: 3 });
    if (!reclaimed) throw new Error("Expected a reclaimed recheck");
    expect(rechecks.complete(next, [violation], currentTime + 150)).toBe(false);
    expect(rechecks.complete(reclaimed, [violation], currentTime + 150)).toBe(
      true,
    );
  });

  it("blocks Publish inside the SQLite transaction until current reviews are confirmed", async () => {
    const id = enqueue("http-accepted");
    accept(id);
    const confirm = () =>
      submissions.reviews.recordReview("lab-a", id, "C1", {
        verdict: "violation",
        evidence: [{ line: 1, text: source }],
        reason: "Private TA decision",
        reviewedAt: new Date(currentTime).toISOString(),
        reviewedBy: staff.id,
      });
    confirm();
    const app = buildApp({
      store: labs,
      queue: submissions,
      classDatabasePath: join(directory, "judge.sqlite"),
      now: () => new Date(currentTime),
      logger: false,
    });
    const headers = { authorization: `Bearer ta:${staff.id}` };
    const publish = () =>
      app.inject({ url: "/labs/lab-a/publish", method: "POST", headers });
    try {
      const revised = await app.inject({
        url: "/labs/lab-a/rubric",
        method: "PATCH",
        headers,
        payload: decrease,
      });
      expect(revised.statusCode).toBe(200);
      expect(revised.json()).toMatchObject({
        labId: "lab-a",
        version: 2,
        constraints: [changed],
      });
      const history = await app.inject({
        url: "/labs/lab-a/rubric-revisions",
        headers: { authorization: `Bearer student:${student.id}` },
      });
      expect(history.statusCode).toBe(200);
      expect(history.headers["cache-control"]).toBe("no-store");
      expect(history.json()).toMatchObject({
        items: [{ constraints: [original] }, { constraints: [changed] }],
      });
      expect(history.body).not.toContain("Private TA decision");

      const pendingCheck = await publish();
      expect(pendingCheck.statusCode).toBe(409);
      expect(pendingCheck.json()).toMatchObject({ pendingReviewCount: 1 });
      await recheckNextConstraints(
        rechecks,
        () => Promise.resolve([violation]),
        () => currentTime,
      );
      expect((await publish()).statusCode).toBe(409);
      confirm();

      const published = await publish();
      expect(published.statusCode).toBe(200);
      expect(published.json()).toMatchObject({
        status: "published",
        publishedBy: staff.id,
      });
      expect(
        submissions.reviews.listConfirmedDeductions("lab-a", id),
      ).toMatchObject([{ constraint: "C1", deduction: 2 }]);
      expect(
        (
          await app.inject({
            url: "/labs/lab-a/rubric",
            method: "PATCH",
            headers,
            payload: { ...decrease, expectedVersion: 2 },
          })
        ).statusCode,
      ).toBe(409);
    } finally {
      await app.close();
    }
  });
});
