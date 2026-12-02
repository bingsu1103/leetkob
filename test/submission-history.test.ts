import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import type { SubmissionHistoryPage } from "../backend/src/submissions/application/read-submission-history.use-case.js";
import { SqliteSubmissionHistoryRepository } from "../backend/src/submissions/infrastructure/sqlite-submission-history.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const firstTime = "2030-01-01T01:00:00.000Z";
const deadline = new Date("2030-01-01T02:00:00.000Z");
const tests = [{ input: "hidden input", expectedOutput: "hidden answer" }];
const firstSource = "int main() { return 0; }";
const secondSource = "int main() { return 1; }";
const owner = { authorization: "Bearer student:fixture-student" };
const classmate = { authorization: "Bearer student:fixture-classmate" };
const outsider = { authorization: "Bearer student:fixture-outsider" };

describe("student submission history", () => {
  let app: ReturnType<typeof buildApp>;
  let database: DatabaseSync;
  let queue: SqliteSubmissionQueue;
  let store: SqliteLabRepository;
  let directory: string;
  let now: Date;

  beforeEach(() => {
    now = new Date(firstTime);
    directory = mkdtempSync(join(tmpdir(), "leetkob-history-test-"));
    const filename = join(directory, "judge.sqlite");
    store = new SqliteLabRepository(filename);
    queue = new SqliteSubmissionQueue(filename);
    database = new DatabaseSync(filename);
    for (const [id, classId, title] of [
      ["fixture-a", "class-a", "Bài A"],
      ["fixture-b", "class-b", "Bài B"],
      ["private-lab", "class-private", "Bài riêng"],
    ] as const) {
      store.seedLab({
        id,
        classId,
        title,
        deadline,
        pendingReviewCount: 0,
        publishedAt: null,
        publishedBy: null,
        tests,
      });
    }
    store.enrollStudent("fixture-student", "class-a");
    store.enrollStudent("fixture-student", "class-b");
    store.enrollStudent("fixture-classmate", "class-a");
    store.enrollStudent("fixture-outsider", "class-private");
    app = buildApp({
      store,
      queue,
      now: () => now,
      submissionHistory: new SqliteSubmissionHistoryRepository(database),
    });
  });

  afterEach(async () => {
    try {
      await app.close();
    } finally {
      database.close();
      queue.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  async function send(
    labId: string,
    key: string,
    source: string,
    identity = owner,
  ) {
    return app.inject({
      url: `/labs/${labId}/submissions`,
      method: "POST",
      headers: { ...identity, "idempotency-key": key },
      payload: { source },
    });
  }

  async function receipt(labId: string, key: string, source = firstSource) {
    const response = await send(labId, key, source);
    expect(response.statusCode).toBe(202);
    return response.json<{ id: string }>().id;
  }

  async function history(
    url = "/me/submissions",
    identity = owner,
  ): Promise<SubmissionHistoryPage> {
    const response = await app.inject({ url, headers: identity });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    return response.json<SubmissionHistoryPage>();
  }

  function finish(id: string, verdict: "AC" | "WA") {
    const claim = queue.claim(now.getTime(), 60_000);
    if (!claim) throw new Error("Expected a queued synthetic submission");
    expect(claim.id).toBe(id);
    expect(queue.complete(claim, { verdict, tests: [{ verdict }] })).toBe(true);
  }

  it("counts the latest insertion while queued and keeps the original receipt on replay after the deadline", async () => {
    const first = await receipt("fixture-a", "first");
    finish(first, "AC");
    const second = await receipt("fixture-a", "second", secondSource);
    const queued = await history("/labs/fixture-a/my-submissions");
    expect(queued).toEqual({
      items: [
        {
          id: second,
          labId: "fixture-a",
          title: "Bài A",
          submittedAt: firstTime,
          status: "queued",
          isCounted: true,
        },
        {
          id: first,
          labId: "fixture-a",
          title: "Bài A",
          submittedAt: firstTime,
          status: "judged",
          verdict: "AC",
          isCounted: false,
        },
      ],
      nextCursor: null,
    });

    finish(second, "WA");
    now = deadline;
    const replay = await send("fixture-a", "first", firstSource);
    expect(replay.statusCode).toBe(202);
    expect(replay.json<{ id: string }>()).toEqual({
      id: first,
      status: "queued",
    });
    const conflict = await send("fixture-a", "first", secondSource);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json<{ type: string }>().type).toMatch(
      /idempotency-conflict$/,
    );
    const closed = await send("fixture-a", "new-key", firstSource);
    expect(closed.statusCode).toBe(409);
    expect(closed.json<{ type: string }>().type).toMatch(/submissions-closed$/);

    const latest = await history(
      "/me/submissions?classId=class-a&labId=fixture-a",
    );
    expect(latest).toEqual({
      ...queued,
      items: [
        { ...queued.items[0], status: "judged", verdict: "WA" },
        queued.items[1],
      ],
    });
    const detail = await app.inject({
      url: `/submissions/${first}`,
      headers: owner,
    });
    expect(detail.json()).toEqual({
      id: first,
      status: "judged",
      result: { verdict: "AC", tests: [{ verdict: "AC" }] },
    });
  });

  it("filters to current enrollments and never returns classmates' attempts or judging data", async () => {
    const first = await receipt("fixture-a", "mine");
    const second = await receipt("fixture-b", "mine");
    expect(
      (await send("fixture-a", "theirs", firstSource, classmate)).statusCode,
    ).toBe(202);
    expect(
      (await send("private-lab", "theirs", firstSource, outsider)).statusCode,
    ).toBe(202);
    const other = await history("/labs/fixture-a/my-submissions", classmate);
    expect(other.items).toHaveLength(1);
    const classmateReceipt = other.items[0]?.id;
    expect(classmateReceipt).toBeDefined();
    expect(classmateReceipt).not.toBe(first);
    const visible = await history();
    expect(visible.items.map(({ id }) => id)).toEqual([second, first]);
    expect(visible.items.every(({ isCounted }) => isCounted)).toBe(true);
    expect(
      (await history("/me/submissions?classId=class-b")).items.map(
        ({ id }) => id,
      ),
    ).toEqual([second]);
    expect(await history("/me/submissions?classId=class-private")).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(await history(`/me/submissions?cursor=${classmateReceipt}`)).toEqual(
      {
        items: [],
        nextCursor: null,
      },
    );
    expect(JSON.stringify(visible)).not.toMatch(
      /source|review|hidden input|hidden answer|tests|studentId/,
    );
    const wrongClass = await app.inject({
      url: "/me/submissions?classId=class-b&labId=fixture-a",
      headers: owner,
    });
    expect(wrongClass.statusCode).toBe(404);

    database
      .prepare(
        "DELETE FROM lab_class_members WHERE class_id = ? AND user_id = ?",
      )
      .run("class-a", "fixture-student");
    expect((await history()).items.map(({ id }) => id)).toEqual([second]);
    for (const labId of ["fixture-a", "private-lab", "missing-lab"]) {
      const response = await app.inject({
        url: `/labs/${labId}/my-submissions`,
        headers: owner,
      });
      expect(response.statusCode).toBe(404);
      expect(response.json<{ type: string }>().type).toMatch(/lab-not-found$/);
    }
  });

  it("uses the last visible receipt as a cursor without duplicating attempts or recounting an older page", async () => {
    const ids = [];
    for (let index = 0; index < 28; index++) {
      const id = await receipt("fixture-a", `try-${index}`);
      finish(id, "AC");
      ids.push(id);
    }
    const page = await history("/labs/fixture-a/my-submissions");
    expect(page.items.map(({ id }) => id)).toEqual(
      ids.toReversed().slice(0, 25),
    );
    expect(page.nextCursor).toBe(ids[3]);
    const older = await history(
      `/labs/fixture-a/my-submissions?cursor=${page.nextCursor}`,
    );
    expect(older.items.map(({ id }) => id)).toEqual(ids.slice(0, 3).reverse());
    expect(older.items.every(({ isCounted }) => !isCounted)).toBe(true);
    expect(older.nextCursor).toBeNull();
  });

  it("leaves unavailable legacy timestamps blank and handles the running state", async () => {
    const id = queue.enqueue(
      "fixture-a",
      "fixture-student",
      "legacy",
      firstSource,
      tests,
    ).id;
    database
      .prepare("UPDATE submissions SET submitted_at = NULL WHERE id = ?")
      .run(id);
    expect(queue.claim(now.getTime(), 60_000)?.id).toBe(id);
    expect((await history()).items).toEqual([
      {
        id,
        labId: "fixture-a",
        title: "Bài A",
        submittedAt: null,
        status: "running",
        isCounted: true,
      },
    ]);
  });

  it("rejects duplicate query fields before reading a private history", async () => {
    const malformed = await app.inject({
      url: "/me/submissions?classId=class-a&classId=class-b",
      headers: owner,
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
    expect((await app.inject({ url: "/me/submissions" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          url: "/me/submissions",
          headers: { authorization: "Bearer ta:fixture-ta" },
        })
      ).statusCode,
    ).toBe(403);
  });
});
