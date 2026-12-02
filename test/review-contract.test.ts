import { expect, it, vi } from "vitest";

import { createHttpApi } from "../backend/src/bootstrap/http-api.factory.js";
import { createConstraintChecker } from "../backend/src/constraints/application/check-constraints.use-case.js";
import { createConfiguredModel } from "../backend/src/constraints/infrastructure/openai-constraint-model.adapter.js";
import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

const now = new Date("2026-11-27T13:05:00Z");
const source = "int main() {\n  return 0;\n}";
const constraint = { id: "C1", text: "Use merge sort.", deduction: 2 };

it("keeps review data visible only to the assigned TA until Publish", async () => {
  const store = new InMemoryLabRepository([
    {
      id: "lab-a",
      classId: "class-a",
      title: "Sort",
      deadline: new Date("2026-11-27T13:00:00Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    },
  ]);
  store.assignTaToClass("ta-a", "class-a");
  store.assignTaToClass("ta-other", "class-b");
  store.enrollStudent("student-a", "class-a");
  const queue = new SqliteSubmissionQueue(":memory:");
  const submissionId = queue.enqueue(
    "lab-a",
    "student-a",
    "attempt",
    source,
    [],
    [constraint],
  ).id;
  const claim = queue.claim(0, 1000);
  if (!claim) throw new Error("Missing queued submission");
  queue.complete(claim, { verdict: "AC", tests: [] }, [
    {
      constraint: constraint.id,
      verdict: "violation",
      evidence: [{ line: 2, text: "  return 0;" }],
      method: "model",
    },
  ]);

  const app = await createHttpApi({
    store,
    queue,
    reviews: queue.reviews,
    now: () => now,
  });
  try {
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    const reviews = "/labs/lab-a/reviews";
    const details = `${reviews}/${submissionId}`;
    const grade = `/submissions/${submissionId}/grade`;
    const publish = "/labs/lab-a/publish";
    function request(path: string, actor: string, options?: RequestInit) {
      return fetch(url + path, {
        ...options,
        headers: {
          Authorization: `Bearer ${actor}`,
          ...(options?.body ? { "Content-Type": "application/json" } : {}),
        },
      });
    }
    const hidden = await request(details, "ta:ta-other");
    expect(hidden.status).toBe(404);
    expect(hidden.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    const studentView = await request(details, "student:student-a");
    expect(studentView.status).toBe(403);
    const verdictOnly = await request(
      `/submissions/${submissionId}`,
      "student:student-a",
    );
    expect(await verdictOnly.json()).toEqual({
      id: submissionId,
      status: "judged",
      result: { verdict: "AC", tests: [] },
    });

    const list = await request(reviews, "ta:ta-a");
    expect(list.status).toBe(200);
    expect(list.headers.get("cache-control")).toBe("no-store");
    expect(await list.json()).toMatchObject({
      items: [
        { submissionId, constraint, verdict: "violation", required: true },
      ],
    });
    const detail = await request(details, "ta:ta-a");
    expect(await detail.json()).toMatchObject({ source });
    expect(
      (await request(publish, "ta:ta-other", { method: "POST" })).status,
    ).toBe(404);
    expect(
      (await request(publish, "student:student-a", { method: "POST" })).status,
    ).toBe(403);
    const blocked = await request(publish, "ta:ta-a", {
      method: "POST",
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ pendingReviewCount: 1 });

    const review = await request(`${details}/C1`, "ta:ta-a", {
      method: "PUT",
      body: JSON.stringify({
        decision: "confirm",
        reason: "The required sort is absent.",
      }),
    });
    expect(review.status).toBe(200);
    expect(await review.json()).toMatchObject({
      review: {
        verdict: "violation",
        reviewedBy: "ta-a",
        evidence: [{ line: 2, text: "  return 0;" }],
      },
    });

    expect((await request(grade, "student:student-a")).status).toBe(404);
    const published = await request(publish, "ta:ta-a", {
      method: "POST",
    });
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({
      status: "published",
      publishedAt: now.toISOString(),
    });
    const releasedGrade = await request(grade, "student:student-a");
    expect(releasedGrade.status).toBe(200);
    expect(await releasedGrade.json()).toMatchObject({
      submissionId,
      score: 8,
      deductions: [{ constraint: "C1", deduction: 2 }],
    });
    const locked = await request(`${details}/C1`, "ta:ta-a", {
      method: "PUT",
      body: JSON.stringify({ decision: "dismiss", reason: "Reconsidered." }),
    });
    expect(locked.status).toBe(409);
  } finally {
    await app.close();
    queue.close();
  }
});

it("routes a model budget denial to the private TA queue and blocks Publish", async () => {
  const labId = "budget-lab";
  const store = new InMemoryLabRepository([
    {
      id: labId,
      classId: "class-a",
      title: "Sort",
      deadline: new Date("2026-11-27T13:00:00Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    },
  ]);
  store.assignTaToClass("ta-a", "class-a");
  store.enrollStudent("student-a", "class-a");

  const fetcher = vi.fn<typeof globalThis.fetch>(() =>
    Promise.reject(new Error("The lab should have stopped the model call")),
  );
  const model = createConfiguredModel({
    env: {
      MODEL_PROVIDER: "openai",
      MODEL_API_KEY: "fixture-key",
      MODEL_SPENDING_CAP_USD_PER_LAB: "0.000001",
      MODEL_MONTHLY_SPENDING_CAP_USD: "5",
    },
    databasePath: ":memory:",
    fetch: fetcher,
  })!;
  const queue = new SqliteSubmissionQueue(":memory:");
  const app = await createHttpApi({
    store,
    queue,
    reviews: queue.reviews,
    now: () => now,
  });
  try {
    const submissionId = queue.enqueue(
      labId,
      "student-a",
      "attempt",
      source,
      [],
      [constraint],
    ).id;
    const claim = queue.claim(0, 1000);
    if (!claim) throw new Error("Missing queued submission");
    const check = createConstraintChecker({
      analyze: () => Promise.resolve(undefined),
      model: model.check,
    });
    const decisions = await check(source, [constraint], {
      labId,
      submissionId,
      statement: "Sort numbers.",
    });
    expect(fetcher).not.toHaveBeenCalled();
    queue.complete(claim, { verdict: "AC", tests: [] }, decisions);

    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    const headers = { Authorization: "Bearer ta:ta-a" };
    const reviews = await fetch(url + `/labs/${labId}/reviews`, { headers });
    expect(reviews.status).toBe(200);
    expect(await reviews.json()).toMatchObject({
      items: [
        {
          submissionId,
          verdict: "unsure",
          required: true,
          reason: "model-budget-exhausted",
        },
      ],
    });
    const blocked = await fetch(url + `/labs/${labId}/publish`, {
      headers,
      method: "POST",
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ pendingReviewCount: 1 });
    const student = await fetch(url + `/submissions/${submissionId}`, {
      headers: { Authorization: "Bearer student:student-a" },
    });
    expect(await student.json()).toEqual({
      id: submissionId,
      status: "judged",
      result: { verdict: "AC", tests: [] },
    });
  } finally {
    await app.close();
    queue.close();
    model.close();
  }
});
