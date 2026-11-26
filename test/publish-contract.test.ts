import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "./helpers/app.js";
import type { Lab } from "../backend/src/domain/labs/lab.model.js";
import { InMemoryLabRepository } from "../backend/src/infrastructure/persistence/in-memory-lab.repository.js";
import { PROBLEM_BASE } from "../backend/src/presentation/http/problems/problem-details.response.js";

const NOW = new Date("2026-11-10T12:00:00.000Z");
const DEADLINE_PASSED = new Date("2026-11-10T11:00:00.000Z");
const DEADLINE_FUTURE = new Date("2026-11-10T13:00:00.000Z");

function lab(overrides: Partial<Lab> = {}): Lab {
  return {
    id: "lab-merge-sort",
    classId: "class-a",
    title: "Merge sort",
    deadline: DEADLINE_PASSED,
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
    ...overrides,
  };
}

function setup(subject = lab()) {
  const store = new InMemoryLabRepository([subject]);
  store.assignTaToClass("ta-a", "class-a");
  store.assignTaToClass("ta-b", "class-b");
  const app = buildApp({ store, now: () => NOW });
  return { app, store, subject };
}

const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("POST /labs/{labId}/publish contract", () => {
  it("reports health without authentication", async () => {
    const context = setup();
    apps.push(context.app);

    const response = await context.app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("formats malformed URL errors as Problem Details", async () => {
    const { app } = setup();
    apps.push(app);
    const url = "/labs/%EA%C3/publish";
    const response = await app.inject({ method: "POST", url });
    expectProblem(response, 400, "invalid-http-request", url);
  });

  it("uses the server clock when no clock is injected", async () => {
    const subject = lab({ deadline: new Date("2020-01-01T00:00:00.000Z") });
    const store = new InMemoryLabRepository([subject]);
    store.assignTaToClass("ta-a", "class-a");
    const app = buildApp({ store });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });

    expect(response.statusCode).toBe(200);
    expect(
      new Date(response.json<{ publishedAt: string }>().publishedAt).getTime(),
    ).toBeGreaterThan(subject.deadline.getTime());
  });

  it("publishes a lab after the deadline when its review queue is complete", async () => {
    const context = setup();
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toMatch(/^application\/json/);
    expect(response.json()).toEqual({
      labId: "lab-merge-sort",
      status: "published",
      publishedAt: NOW.toISOString(),
      publishedBy: "ta-a",
    });
    expect(context.subject.publishedAt).toEqual(NOW);
  });

  it("is idempotent and preserves the first publication audit fields", async () => {
    const firstPublish = new Date("2026-11-09T12:00:00.000Z");
    const context = setup(
      lab({ publishedAt: firstPublish, publishedBy: "ta-original" }),
    );
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "published",
      publishedAt: firstPublish.toISOString(),
      publishedBy: "ta-original",
    });
  });

  it("keeps the first publication audit when two authorized TAs publish concurrently", async () => {
    const context = setup();
    context.store.assignTaToClass("ta-second", "class-a");
    apps.push(context.app);

    const responses = await Promise.all(
      ["ta-a", "ta-second"].map((ta) =>
        context.app.inject({
          method: "POST",
          url: "/labs/lab-merge-sort/publish",
          headers: { authorization: `Bearer ta:${ta}` },
        }),
      ),
    );

    expect(responses.map((response) => response.statusCode)).toEqual([
      200, 200,
    ]);
    const winner = context.subject.publishedBy;
    expect(["ta-a", "ta-second"]).toContain(winner);
    for (const response of responses) {
      expect(response.json()).toEqual({
        labId: "lab-merge-sort",
        status: "published",
        publishedAt: NOW.toISOString(),
        publishedBy: winner,
      });
    }
  });

  it("returns RFC 9457 authentication-required when no token is supplied", async () => {
    const context = setup();
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
    });

    expectProblem(
      response,
      401,
      "authentication-required",
      "/labs/lab-merge-sort/publish",
    );
  });

  it("returns ta-role-required when a student calls it", async () => {
    const context = setup();
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer student:student-a" },
    });

    expectProblem(
      response,
      403,
      "ta-role-required",
      "/labs/lab-merge-sort/publish",
    );
  });

  it("hides a lab owned by another class behind lab-not-found", async () => {
    const context = setup();
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer ta:ta-b" },
    });

    expectProblem(
      response,
      404,
      "lab-not-found",
      "/labs/lab-merge-sort/publish",
    );
  });

  it("returns lab-not-found for an unknown lab", async () => {
    const context = setup();
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/missing/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });

    expectProblem(response, 404, "lab-not-found", "/labs/missing/publish");
  });

  it("refuses publication before the submission deadline", async () => {
    const context = setup(lab({ deadline: DEADLINE_FUTURE }));
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });

    expectProblem(
      response,
      409,
      "submission-deadline-not-reached",
      "/labs/lab-merge-sort/publish",
    );
  });

  it("refuses publication and reports the count while reviews are pending", async () => {
    const context = setup(lab({ pendingReviewCount: 3 }));
    apps.push(context.app);

    const response = await context.app.inject({
      method: "POST",
      url: "/labs/lab-merge-sort/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });

    expectProblem(
      response,
      409,
      "reviews-pending",
      "/labs/lab-merge-sort/publish",
    );
    expect(response.json()).toMatchObject({ pendingReviewCount: 3 });
    expect(context.subject.publishedAt).toBeNull();
  });
});

function expectProblem(
  response: {
    statusCode: number;
    headers: Record<string, string | string[] | number | undefined>;
    json(): unknown;
  },
  status: number,
  slug: string,
  instance: string,
): void {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toMatch(
    /^application\/problem\+json/,
  );
  expect(response.json()).toMatchObject({
    type: `${PROBLEM_BASE}/${slug}`,
    status,
    instance,
  });
}
