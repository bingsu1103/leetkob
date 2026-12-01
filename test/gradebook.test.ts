import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Constraint } from "../backend/src/constraints/domain/constraint.model.js";
import type { JudgeResult } from "../backend/src/judging/domain/judge.model.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const initialTime = Date.parse("2026-12-01T12:00:00.000Z");
const source = "synthetic graded submission";
const constraints: readonly Constraint[] = [
  { id: "C1", text: "First requirement", deduction: 3 },
  { id: "C2", text: "Second requirement", deduction: 4 },
];
const headers = (actor: string) => ({ authorization: `Bearer ${actor}` });

describe("gradebook and publication", () => {
  let directory: string;
  let path: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let database: DatabaseSync;
  let app: ReturnType<typeof buildApp> | undefined;
  let now: number;
  let attempt: number;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-gradebook-test-"));
    path = join(directory, "judge.sqlite");
    store = new SqliteLabRepository(path);
    queue = new SqliteSubmissionQueue(path);
    database = new DatabaseSync(path);
    now = initialTime;
    attempt = 0;
    store.assignTaToClass("staff-a", "class-a");
    store.assignTaToClass("staff-alternate", "class-a");
    store.assignTaToClass("staff-b", "class-b");
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    database.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function start(withIdentity = true) {
    app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: path,
      ...(withIdentity ? { identityDatabasePath: path } : {}),
      now: () => new Date(now),
      logger: false,
    });
    return app;
  }

  function seedLab(
    id: string,
    classId = "class-a",
    rules: readonly Constraint[] = [],
    deadline = initialTime - 1000,
  ) {
    store.seedLab({
      id,
      classId,
      title: `Fixture ${id}`,
      deadline: new Date(deadline),
      constraints: rules,
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
  }

  function judged(
    labId: string,
    studentId: string,
    verdict: JudgeResult["verdict"] = "AC",
  ) {
    const lab = store.findLab(labId);
    if (!lab) throw new Error("Missing fixture lab");
    store.enrollStudent(studentId, lab.classId);
    const receipt = queue.enqueue(
      labId,
      studentId,
      `attempt-${++attempt}`,
      source,
      [],
      lab.constraints,
    );
    const claim = queue.claim(now, 60_000);
    if (!claim || claim.id !== receipt.id)
      throw new Error("Missing fixture claim");
    queue.complete(claim, { verdict, tests: [] });
    return receipt.id;
  }

  function confirm(
    labId: string,
    id: string,
    rules: readonly Constraint[] = constraints,
  ) {
    for (const rule of rules) {
      queue.reviews.recordReview(labId, id, rule.id, {
        verdict: "violation",
        evidence: [{ line: 1, text: source }],
        reason: "Synthetic human review",
        reviewedBy: "staff-a",
        reviewedAt: new Date(now).toISOString(),
      });
    }
  }

  it("scopes grades to their owners and class TAs, and counts only the latest attempt", async () => {
    seedLab("lab-a", "class-a", constraints);
    seedLab("lab-extra");
    seedLab("lab-unpublished");
    seedLab("lab-b", "class-b");
    const superseded = judged("lab-a", "student-main");
    const counted = judged("lab-a", "student-main");
    const nonAccepted = judged("lab-a", "student-second", "WA");
    const extra = judged("lab-extra", "student-main");
    const cross = judged("lab-b", "student-main");
    const unpublished = judged("lab-unpublished", "student-main");
    confirm("lab-a", counted);
    const api = start();

    expect(
      (
        await api.inject({
          url: "/me/grades",
          headers: headers("student:student-main"),
        })
      ).json(),
    ).toEqual({ items: [], nextCursor: null });
    expect(
      (
        await api.inject({
          url: `/submissions/${counted}/grade`,
          headers: headers("student:student-main"),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await api.inject({ url: "/classes/class-a/gradebook" })).statusCode,
    ).toBe(401);
    expect(
      (
        await api.inject({
          url: "/classes/class-a/gradebook",
          headers: headers("student:student-main"),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await api.inject({
          url: "/classes/class-a/gradebook",
          headers: headers("ta:staff-b"),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await api.inject({ url: "/me/grades", headers: headers("ta:staff-a") }))
        .statusCode,
    ).toBe(403);

    for (const [labId, ta] of [
      ["lab-a", "staff-a"],
      ["lab-extra", "staff-a"],
      ["lab-b", "staff-b"],
    ]) {
      expect(
        (
          await api.inject({
            url: `/labs/${labId}/publish`,
            method: "POST",
            headers: headers(`ta:${ta}`),
          })
        ).statusCode,
      ).toBe(200);
    }
    const mine = await api.inject({
      url: "/me/grades?classId=class-a",
      headers: headers("student:student-main"),
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.headers["cache-control"]).toBe("no-store");
    expect(
      mine
        .json<{ items: { submissionId: string }[] }>()
        .items.map(({ submissionId }) => submissionId)
        .sort(),
    ).toEqual([counted, extra].sort());
    const otherClass = await api.inject({
      url: "/me/grades?classId=class-b",
      headers: headers("student:student-main"),
    });
    expect(otherClass.json()).toMatchObject({
      items: [{ submissionId: cross, score: 10, revision: 1 }],
    });
    expect(
      (
        await api.inject({
          url: "/me/grades?classId=class-hidden",
          headers: headers("student:student-main"),
        })
      ).statusCode,
    ).toBe(404);

    const details = await api.inject({
      url: `/submissions/${counted}/grade`,
      headers: headers("student:student-main"),
    });
    expect(details.json()).toMatchObject({
      submissionId: counted,
      score: 3,
      deductions: [
        { constraint: "C1", deduction: 3 },
        { constraint: "C2", deduction: 4 },
      ],
    });
    expect(
      (
        await api.inject({
          url: `/submissions/${nonAccepted}/grade`,
          headers: headers("student:student-second"),
        })
      ).json(),
    ).toEqual({ submissionId: nonAccepted, score: 0, deductions: [] });
    expect(
      (
        await api.inject({
          url: `/submissions/${counted}/grade`,
          headers: headers("student:student-second"),
        })
      ).statusCode,
    ).toBe(404);
    for (const id of [superseded, unpublished]) {
      expect(
        (
          await api.inject({
            url: `/submissions/${id}/grade`,
            headers: headers("student:student-main"),
          })
        ).statusCode,
      ).toBe(404);
    }

    const filtered = await api.inject({
      url: "/classes/class-a/gradebook?labId=lab-a",
      headers: headers("ta:staff-a"),
    });
    expect(filtered.statusCode).toBe(200);
    expect(
      filtered
        .json<{ items: { submissionId: string; score: number }[] }>()
        .items.map(({ submissionId, score }) => [submissionId, score])
        .sort(),
    ).toEqual(
      [
        [counted, 3],
        [nonAccepted, 0],
      ].sort(),
    );
    expect(filtered.body).not.toContain("Synthetic human review");
    expect(
      (
        await api.inject({
          url: "/classes/class-a/gradebook?labId=lab-b",
          headers: headers("ta:staff-a"),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await api.inject({
          url: "/classes/class-a/gradebook?labId=lab-a&labId=lab-extra",
          headers: headers("ta:staff-a"),
        })
      ).statusCode,
    ).toBe(400);
  });

  it("escapes CSV names and returns a complete export across gradebook pages", async () => {
    seedLab("lab-a");
    for (let index = 1; index <= 27; index += 1)
      judged("lab-a", `student-${String(index).padStart(2, "0")}`);
    const api = start();
    const ta = headers("ta:staff-a");
    expect(
      (
        await api.inject({
          method: "POST",
          url: "/labs/lab-a/publish",
          headers: ta,
        })
      ).statusCode,
    ).toBe(200);
    database
      .prepare(
        "INSERT INTO accounts (id, username, display_name, role) VALUES (?, ?, ?, 'student')",
      )
      .run("student-01", "fixture-login", '=Fixture, "Quoted"\nSecond line');

    const first = (
      await api.inject({ url: "/classes/class-a/gradebook", headers: ta })
    ).json<{ items: { submissionId: string }[]; nextCursor: string | null }>();
    expect(first.items).toHaveLength(25);
    expect(first.nextCursor).toBe(first.items.at(-1)?.submissionId);
    const last = (
      await api.inject({
        url: `/classes/class-a/gradebook?cursor=${encodeURIComponent(first.nextCursor ?? "")}`,
        headers: ta,
      })
    ).json<{ items: { submissionId: string }[]; nextCursor: string | null }>();
    expect(last.items).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
    expect(
      new Set(
        [...first.items, ...last.items].map(({ submissionId }) => submissionId),
      ).size,
    ).toBe(27);
    const csv = await api.inject({
      url: "/classes/class-a/gradebook.csv?labId=lab-a",
      headers: ta,
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(csv.headers["content-disposition"]).toBe(
      'attachment; filename="leetkob-gradebook.csv"',
    );
    expect(csv.headers["cache-control"]).toBe("no-store");
    expect(csv.body.match(/\r\n/g)).toHaveLength(28);
    expect(csv.body).toContain(
      `"student-01","'=Fixture, ""Quoted""\nSecond line","lab-a","10"`,
    );
    expect(csv.body).toContain(`"student-27","student-27","lab-a","10"`);
  });

  it("keeps the first Publish audit on retry and rolls back a failed snapshot transaction", async () => {
    seedLab("lab-a", "class-a", [], initialTime + 1000);
    const id = judged("lab-a", "student-main");
    const api = start();
    const ta = headers("ta:staff-a");
    const request = (actor = ta) =>
      api.inject({
        method: "POST",
        url: "/labs/lab-a/publish",
        headers: actor,
      });
    const readiness = () =>
      api.inject({ url: "/labs/lab-a/publication-readiness", headers: ta });
    expect((await readiness()).json()).toMatchObject({
      countedPendingJudge: 0,
      pendingReviews: 0,
      pendingRechecks: 0,
      canPublish: false,
    });
    expect((await request()).statusCode).toBe(409);
    now += 1000;
    expect((await readiness()).json()).toMatchObject({ canPublish: true });

    database.exec(`CREATE TRIGGER fixture_fail_publish BEFORE INSERT ON app_outbox
      WHEN NEW.kind = 'lab.published' BEGIN SELECT RAISE(ABORT, 'synthetic outbox failure'); END`);
    expect((await request()).statusCode).toBe(500);
    expect(store.findLab("lab-a")?.publishedAt).toBeNull();
    expect(
      database.prepare("SELECT COUNT(*) AS count FROM published_grades").get(),
    ).toEqual({ count: 0 });
    expect(
      database.prepare("SELECT COUNT(*) AS count FROM grade_revisions").get(),
    ).toEqual({ count: 0 });
    database.exec("DROP TRIGGER fixture_fail_publish");

    const first = await request();
    expect(first.statusCode).toBe(200);
    now += 1000;
    const replay = await request(headers("ta:staff-alternate"));
    expect(replay.json()).toEqual(first.json());
    expect((await readiness()).json()).toMatchObject({
      publishedAt: new Date(initialTime + 1000).toISOString(),
      canPublish: false,
    });
    expect(
      database
        .prepare(
          "SELECT submission_id, revision, decided_by FROM grade_revisions",
        )
        .all(),
    ).toEqual([{ submission_id: id, revision: 1, decided_by: "staff-a" }]);
    expect(
      database
        .prepare(
          "SELECT kind, subject_id, class_id, recipient_id FROM app_outbox",
        )
        .all(),
    ).toEqual([
      {
        kind: "lab.published",
        subject_id: "lab-a",
        class_id: "class-a",
        recipient_id: null,
      },
    ]);
  });

  it("backfills legacy grades without replaying publication events and when identity is unavailable", async () => {
    seedLab("legacy-lab", "class-a", constraints);
    const before = judged("legacy-lab", "student-main");
    const counted = judged("legacy-lab", "student-main");
    confirm("legacy-lab", counted);
    const originalTime = new Date(now);
    expect(store.publish("legacy-lab", "staff-a", originalTime).status).toBe(
      "published",
    );
    now += 100_000;
    const api = start(false);
    const student = headers("student:student-main");
    const legacy = await api.inject({
      url: `/submissions/${counted}/grade`,
      headers: student,
    });
    expect(legacy.statusCode).toBe(200);
    expect(legacy.json()).toMatchObject({ submissionId: counted, score: 3 });
    expect(
      (
        await api.inject({
          url: `/submissions/${before}/grade`,
          headers: student,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      database
        .prepare("SELECT decided_by, decided_at FROM grade_revisions")
        .all(),
    ).toEqual([
      { decided_by: "staff-a", decided_at: originalTime.toISOString() },
    ]);
    expect(
      database.prepare("SELECT COUNT(*) AS count FROM app_outbox").get(),
    ).toEqual({ count: 0 });

    const grades = await api.inject({
      url: "/classes/class-a/gradebook",
      headers: headers("ta:staff-a"),
    });
    expect(grades.statusCode).toBe(200);
    expect(grades.json()).toMatchObject({
      items: [{ submissionId: counted, studentName: "student-main", score: 3 }],
      nextCursor: null,
    });
  });

  it("floors accepted grades at zero and revokes student grade access with class membership", async () => {
    const heavy = [
      { id: "C1", text: "First rule", deduction: 6 },
      { id: "C2", text: "Second rule", deduction: 7 },
    ];
    seedLab("lab-a", "class-a", heavy);
    const id = judged("lab-a", "student-main");
    confirm("lab-a", id, heavy);
    const api = start();
    const ta = headers("ta:staff-a");
    const student = headers("student:student-main");
    const details = () =>
      api.inject({ url: `/submissions/${id}/grade`, headers: student });

    expect(
      (
        await api.inject({
          url: "/labs/lab-a/publication-readiness",
          headers: student,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await api.inject({ url: "/labs/lab-a/publication-readiness" }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await api.inject({
          url: "/labs/lab-a/publish",
          method: "POST",
          headers: ta,
        })
      ).statusCode,
    ).toBe(200);
    expect((await details()).json()).toMatchObject({
      score: 0,
      deductions: [{ deduction: 6 }, { deduction: 7 }],
    });

    database
      .prepare(
        "DELETE FROM lab_class_members WHERE class_id = ? AND user_id = ? AND role = 'student'",
      )
      .run("class-a", "student-main");
    expect((await details()).statusCode).toBe(404);
    expect(
      (await api.inject({ url: "/me/grades", headers: student })).json(),
    ).toEqual({ items: [], nextCursor: null });
    expect(
      (
        await api.inject({ url: "/classes/class-a/gradebook", headers: ta })
      ).json(),
    ).toMatchObject({ items: [{ submissionId: id, score: 0 }] });
  });
});
