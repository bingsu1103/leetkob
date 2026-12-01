import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

it("reports queue latency and safe trace events with scoped access", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-ops-"));
  const database = join(directory, "store.sqlite");
  const store = new SqliteLabRepository(database);
  const queue = new SqliteSubmissionQueue(database);
  const now = new Date("2026-12-01T00:02:10.000Z");
  store.seedLab({
    id: "lab-ops",
    classId: "ops-class",
    title: "Lab ops",
    deadline: new Date("2026-12-02T00:00:00Z"),
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
    tests: [{ input: "3", expectedOutput: "hidden-test" }],
  });
  store.enrollStudent("ops-student", "ops-class");
  store.assignTaToClass("ops-ta", "ops-class");
  queue.enqueue(
    "lab-ops",
    "ops-student",
    "old",
    "private-test-source",
    [],
    [],
    "",
    undefined,
    Date.parse("2026-12-01T00:00:00Z"),
  );
  const app = buildApp({
    store,
    queue,
    reviews: queue.reviews,
    now: () => now,
    identityDatabasePath: database,
    classDatabasePath: database,
  });
  try {
    const admin = { authorization: "Bearer admin:test-operator" };
    const student = { authorization: "Bearer student:ops-student" };
    const submit = await app.inject({
      url: "/labs/lab-ops/submissions",
      method: "POST",
      headers: { ...student, "idempotency-key": "ops-next" },
      payload: { source: "synthetic-new-source" },
    });
    expect(submit.statusCode).toBe(202);
    const overview = await app.inject({ url: "/ops/overview", headers: admin });
    expect(overview.statusCode).toBe(200);
    expect(overview.json()).toMatchObject({
      queueDepth: 2,
      oldestQueuedMs: 130000,
      alerts: ["Worker không phản hồi", "Bài đang chờ quá ngưỡng"],
    });
    expect(
      (await app.inject({ url: "/ops/overview", headers: student })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url: "/ops/labs/lab-ops/budget",
          headers: { authorization: "Bearer ta:another-ta" },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          url: "/ops/labs/lab-ops/budget",
          headers: { authorization: "Bearer ta:ops-ta" },
        })
      ).json(),
    ).toMatchObject({ spent: 0, reserved: 0 });
    const trace = await app.inject({ url: "/ops/events", headers: admin });
    expect(trace.json()).toMatchObject({
      items: [
        {
          kind: "submission.received",
          requestId: submit.headers["x-request-id"],
        },
      ],
    });
    expect(trace.body).not.toContain("synthetic-new-source");
    expect(trace.body).not.toContain("ops-student");
    expect(trace.body).not.toContain("hidden-test");
  } finally {
    await app.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
