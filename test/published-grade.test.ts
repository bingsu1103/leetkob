import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

it("keeps scores private until Publish and exposes only human-confirmed deductions", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-grade-"));
  const database = join(directory, "submissions.sqlite");
  const store = new SqliteLabRepository(database);
  store.seedLab({
    id: "lab",
    title: "Synthetic lab",
    classId: "class",
    deadline: new Date(0),
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
  });
  store.assignTaToClass("ta", "class");
  store.enrollStudent("student", "class");
  store.enrollStudent("other", "class");
  const queue = new SqliteSubmissionQueue(database);
  const constraints = [
    { id: "c", text: "Use the required algorithm.", deduction: 3 },
  ];
  const { id } = queue.enqueue(
    "lab",
    "student",
    "key",
    "int main(){}",
    [],
    constraints,
  );
  const claim = queue.claim(Date.now(), 60_000);
  if (!claim) throw new Error("Test queue is empty");
  queue.complete(claim, { verdict: "AC", tests: [] }, [
    {
      constraint: "c",
      method: "model",
      verdict: "violation",
      evidence: [{ line: 1, text: "int main(){}" }],
    },
  ]);
  const app = buildApp({ store, queue, reviews: queue.reviews });
  const student = { authorization: "Bearer student:student" };
  const ta = { authorization: "Bearer ta:ta" };
  const url = `/submissions/${id}/grade`;
  try {
    expect((await app.inject({ url, headers: student })).statusCode).toBe(404);
    const blocked = await app.inject({
      method: "POST",
      url: "/labs/lab/publish",
      headers: ta,
    });
    expect(blocked.statusCode).toBe(409);
    const reviewed = await app.inject({
      method: "PUT",
      url: `/labs/lab/reviews/${id}/c`,
      headers: ta,
      payload: {
        decision: "confirm",
        lines: [1],
        reason: "Required algorithm absent.",
      },
    });
    expect(reviewed.statusCode).toBe(200);
    expect((await app.inject({ url, headers: student })).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/labs/lab/publish",
          headers: ta,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          url,
          headers: { authorization: "Bearer student:other" },
        })
      ).statusCode,
    ).toBe(404);
    expect((await app.inject({ url, headers: student })).json()).toEqual({
      submissionId: id,
      score: 7,
      deductions: [
        {
          constraint: "c",
          description: constraints[0]?.text,
          deduction: 3,
          evidence: [{ line: 1, text: "int main(){}" }],
          reason: "Required algorithm absent.",
        },
      ],
    });
  } finally {
    await app.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
