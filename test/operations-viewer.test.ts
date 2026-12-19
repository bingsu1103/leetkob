import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { createAccessCode } from "../backend/src/shared/presentation/http/access-code.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const secret = "fixture-access-secret-of-at-least-32-characters";

describe("read-only operations access", () => {
  let directory: string;
  let store: SqliteLabRepository;
  let queue: SqliteSubmissionQueue;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-viewer-"));
    const path = join(directory, "judge.sqlite");
    store = new SqliteLabRepository(path);
    queue = new SqliteSubmissionQueue(path);
    store.seedLab({
      id: "lab-viewer",
      classId: "class-viewer",
      title: "Viewer fixture",
      deadline: new Date("2099-01-01T00:00:00Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
    app = buildApp({
      store,
      queue,
      reviews: queue.reviews,
      classDatabasePath: path,
      identityDatabasePath: path,
      accessCodeSecret: secret,
    });
  });

  afterEach(async () => {
    await app.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const viewer = (key = secret) => ({
    authorization: `Bearer ${createAccessCode("viewer:marker", key)}`,
  });

  it.each([
    "/ops/overview",
    "/ops/metrics",
    "/ops/alerts",
    "/ops/events",
    "/ops/reports/load",
    "/ops/labs/lab-viewer/budget",
  ])("reads %s with a signed viewer code", async (url) => {
    expect((await app.inject({ url, headers: viewer() })).statusCode).toBe(200);
  });

  it("rejects forged and unsigned viewer codes", async () => {
    for (const headers of [
      viewer(`${secret}-other`),
      { authorization: "Bearer viewer:marker" },
    ])
      expect(
        (await app.inject({ url: "/ops/overview", headers })).statusCode,
      ).toBe(401);
  });

  it.each([
    ["GET", "/me/submissions"],
    ["GET", "/me/ta-dashboard"],
    ["GET", "/labs/lab-viewer"],
    ["GET", "/classes"],
    ["GET", "/admin/accounts"],
    ["POST", "/labs/lab-viewer/submissions"],
    ["POST", "/labs/lab-viewer/publish"],
  ] as const)("gives a viewer no access to %s %s", async (method, url) => {
    const { statusCode } = await app.inject({
      method,
      url,
      headers: viewer(),
      ...(method === "POST" ? { payload: {} } : {}),
    });
    const anonymous = await app.inject({
      method,
      url,
      ...(method === "POST" ? { payload: {} } : {}),
    });
    expect(statusCode).toBe(anonymous.statusCode);
    expect(statusCode).toBeGreaterThanOrEqual(400);
  });
});
