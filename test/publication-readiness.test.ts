import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

describe("readiness, publication and grade snapshots", () => {
  it("blocks unfinished grading, then publishes one consistent snapshot", async () => {
    const directory = mkdtempSync(join(tmpdir(), "leetkob-publication-"));
    const database = join(directory, "judge.sqlite");
    const store = new SqliteLabRepository(database);
    const queue = new SqliteSubmissionQueue(database);
    const ta = { authorization: "Bearer ta:ta-review" };
    const student = { authorization: "Bearer student:sv-review" };
    const outside = { authorization: "Bearer ta:ta-outsider" };
    const now = new Date("2026-12-01T12:00:00Z");
    store.seedLab({
      id: "finish-lab",
      classId: "lab-class",
      title: "Điểm thử",
      deadline: new Date("2026-12-01T00:00:00Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
    store.assignTaToClass("ta-review", "lab-class");
    store.enrollStudent("sv-review", "lab-class");
    const receipt = queue.enqueue(
      "finish-lab",
      "sv-review",
      "test",
      "synthetic source",
      [],
    );
    const app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: database,
      identityDatabasePath: database,
      now: () => now,
    });
    try {
      const readiness = "/labs/finish-lab/publication-readiness";
      const publish = "/labs/finish-lab/publish";
      const load = await app.inject({ url: readiness, headers: ta });
      expect(load.statusCode).toBe(200);
      expect(load.json()).toMatchObject({
        countedPendingJudge: 1,
        pendingReviews: 0,
        canPublish: false,
      });
      expect(
        (await app.inject({ url: readiness, headers: outside })).statusCode,
      ).toBe(404);
      expect(
        (await app.inject({ url: publish, headers: ta, method: "POST" }))
          .statusCode,
      ).toBe(409);
      expect(
        (await app.inject({ url: "/me/grades", headers: student })).json(),
      ).toEqual({ items: [], nextCursor: null });
      const claim = queue.claim(now.getTime(), 60_000);
      if (!claim) throw new Error("Missing fixture claim");
      queue.complete(claim, { verdict: "AC", tests: [] });
      const releases = await Promise.all(
        [1, 2].map(() =>
          app.inject({ url: publish, headers: ta, method: "POST" }),
        ),
      );
      expect(releases.map((entry) => entry.statusCode)).toEqual([200, 200]);
      expect(releases[0]?.json()).toEqual(releases[1]?.json());
      const grade = await app.inject({
        url: `/submissions/${receipt.id}/grade`,
        headers: student,
      });
      expect(grade.json()).toEqual({
        submissionId: receipt.id,
        score: 10,
        deductions: [],
      });
      const grades = await app.inject({ url: "/me/grades", headers: student });
      expect(grades.json()).toMatchObject({
        items: [{ submissionId: receipt.id, score: 10, revision: 1 }],
      });
      const csv = await app.inject({
        url: "/classes/lab-class/gradebook.csv",
        headers: ta,
      });
      expect(csv.headers["content-type"]).toContain("text/csv");
      expect(csv.body).toContain("sv-review");
      expect(
        (
          await app.inject({
            url: "/classes/lab-class/gradebook.csv",
            headers: outside,
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
      queue.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
