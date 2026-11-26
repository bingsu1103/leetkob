import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./helpers/app.js";
import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { judgeNextSubmission } from "../backend/src/judging/application/judge-next-submission.use-case.js";

const now = new Date("2026-11-27T10:00:00Z");
const student = { authorization: "Bearer student:student-a" };
const tests = [{ input: "private input", expectedOutput: "private output" }];
const result = { verdict: "AC", tests: [{ verdict: "AC" }] } as const;

let directory: string;
let queue: SqliteSubmissionQueue;
let app: ReturnType<typeof buildApp>;
let clock: Date;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-queue-"));
  queue = new SqliteSubmissionQueue(join(directory, "submissions.sqlite"));
  clock = now;
  const store = new InMemoryLabRepository([
    {
      id: "lab-a",
      classId: "class-a",
      title: "A",
      deadline: new Date(now.getTime() + 1000),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
      tests,
    },
    {
      id: "lab-closed",
      classId: "class-a",
      title: "Closed",
      deadline: new Date(now.getTime() + 1000),
      pendingReviewCount: 0,
      publishedAt: now,
      publishedBy: "ta-a",
    },
    {
      id: "lab-no-tests",
      classId: "class-a",
      title: "Empty",
      deadline: new Date(now.getTime() + 1000),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    },
  ]);
  store.enrollStudent("student-a", "class-a");
  store.enrollStudent("classmate", "class-a");
  store.enrollStudent("student-b", "class-b");
  store.assignTaToClass("ta-a", "class-a");
  app = buildApp({ store, queue, now: () => clock });
});

afterEach(async () => {
  vi.useRealTimers();
  await app.close();
  queue.close();
  rmSync(directory, { recursive: true, force: true });
});

function submit(source = "int main(){}", key = "try-1") {
  return app.inject({
    method: "POST",
    url: "/labs/lab-a/submissions",
    headers: { ...student, "idempotency-key": key },
    payload: { source },
  });
}

describe("submission HTTP contract", () => {
  it("queues offline, then exposes one committed result after a worker restarts", async () => {
    const response = await submit();
    expect(response.statusCode).toBe(202);
    const receipt = response.json<{ id: string; status: string }>();
    expect(receipt.status).toBe("queued");
    const url = `/submissions/${receipt.id}`;
    expect(response.headers.location).toBe(url);
    expect((await app.inject({ url, headers: student })).json()).toEqual(
      receipt,
    );

    const worker = new SqliteSubmissionQueue(
      join(directory, "submissions.sqlite"),
    );
    try {
      expect(
        await judgeNextSubmission(worker, async (source, cases) => {
          await Promise.resolve();
          expect(source).toBe("int main(){}");
          expect(cases).toEqual(tests);
          expect((await app.inject({ url, headers: student })).json()).toEqual({
            id: receipt.id,
            status: "running",
          });
          return result;
        }),
      ).toBe(true);
    } finally {
      worker.close();
    }

    const restarted = new SqliteSubmissionQueue(
      join(directory, "submissions.sqlite"),
    );
    try {
      await expect(
        judgeNextSubmission(restarted, () => Promise.resolve(result)),
      ).resolves.toBe(false);
      expect((await app.inject({ url, headers: student })).json()).toEqual({
        id: receipt.id,
        status: "judged",
        result,
      });
    } finally {
      restarted.close();
    }
  });

  it("replays the original receipt even after the deadline and rejects a changed payload", async () => {
    const first = await submit();
    const duplicate = await submit();
    expect(duplicate.json()).toEqual(first.json());
    clock = new Date(now.getTime() + 1000);
    expect((await submit()).json()).toEqual(first.json());
    expect((await submit("int main(){return 1;}")).json()).toMatchObject({
      type: "https://leetkob.example/problems/idempotency-conflict",
      status: 409,
    });
    expect((await submit("int main(){}", "try-2")).json()).toMatchObject({
      type: "https://leetkob.example/problems/submissions-closed",
      status: 409,
    });
  });

  it("uses the same lab publication state for Publish and submissions", async () => {
    clock = new Date(now.getTime() + 1000);
    const publication = await app.inject({
      method: "POST",
      url: "/labs/lab-a/publish",
      headers: { authorization: "Bearer ta:ta-a" },
    });
    expect(publication.statusCode).toBe(200);

    // Publication closes submissions even if the clock moves backwards.
    clock = now;
    expect((await submit()).json()).toMatchObject({
      type: "https://leetkob.example/problems/submissions-closed",
      status: 409,
    });
  });

  it.each([
    ["lab-a", {}, 401, "authentication-required"],
    [
      "lab-a",
      { authorization: "Bearer ta:ta-a" },
      403,
      "student-role-required",
    ],
    [
      "lab-a",
      { authorization: "Bearer student:student-b" },
      404,
      "lab-not-found",
    ],
    ["missing", student, 404, "lab-not-found"],
    ["lab-closed", student, 409, "submissions-closed"],
    ["lab-no-tests", student, 409, "judging-unavailable"],
  ])(
    "protects submission creation in %s (%s)",
    async (lab, headers, status, slug) => {
      const response = await app.inject({
        method: "POST",
        url: `/labs/${lab}/submissions`,
        headers: { ...headers, "idempotency-key": "try-1" },
        payload: { source: "int main(){}" },
      });
      expect(response.statusCode).toBe(status);
      expect(response.headers["content-type"]).toMatch(
        /^application\/problem\+json/,
      );
      expect(response.json()).toMatchObject({
        type: `https://leetkob.example/problems/${slug}`,
        status,
        instance: `/labs/${lab}/submissions`,
      });
    },
  );

  it.each([
    [{ source: "🚀".repeat(16385) }, "try-1"],
    [{ source: "" }, "try-1"],
    [{ source: "ok", tests }, "try-1"],
    [{ source: "ok" }, ""],
    [{ source: "ok" }, "contains spaces"],
  ])("rejects an invalid submission request (%#)", async (payload, key) => {
    const response = await app.inject({
      method: "POST",
      url: "/labs/lab-a/submissions",
      headers: { ...student, "idempotency-key": key },
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      type: "https://leetkob.example/problems/invalid-submission",
      status: 400,
    });
  });

  it("returns problem details for malformed JSON and unknown routes", async () => {
    const malformed = await app.inject({
      method: "POST",
      url: "/labs/lab-a/submissions",
      headers: { ...student, "content-type": "application/json" },
      payload: "{",
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.headers["content-type"]).toMatch(
      /^application\/problem\+json/,
    );
    const unknown = await app.inject({ url: "/missing" });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.headers["content-type"]).toMatch(
      /^application\/problem\+json/,
    );
  });

  it.each([
    ["application/json", "", 400],
    [
      "application/json",
      JSON.stringify({ source: "x".repeat(400 * 1024) }),
      413,
    ],
    ["application/xml", "<source />", 415],
  ])(
    "keeps Problem Details for body parser errors (%#)",
    async (type, payload, status) => {
      const url = "/labs/lab-a/submissions";
      const response = await app.inject({
        method: "POST",
        url,
        headers: {
          ...student,
          "content-type": type,
          "idempotency-key": "parser-error",
        },
        payload,
      });
      expect(response.statusCode).toBe(status);
      expect(response.headers["content-type"]).toMatch(
        /^application\/problem\+json/,
      );
      expect(response.json()).toMatchObject({
        type: "https://leetkob.example/problems/invalid-http-request",
        status,
        instance: url,
      });
    },
  );

  it("does not expose unexpected storage errors", async () => {
    vi.spyOn(queue, "findRequest").mockImplementationOnce(() => {
      throw new Error("private SQLite diagnostic");
    });
    const response = await submit();
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      type: "https://leetkob.example/problems/internal-error",
      status: 500,
    });
    expect(response.body).not.toContain("private SQLite diagnostic");
  });

  it("hides submission status from classmates and other classes", async () => {
    const receipt = (await submit()).json<{ id: string }>();
    for (const user of ["classmate", "student-b", "student-a"]) {
      const id = user === "student-a" ? "missing" : receipt.id;
      const response = await app.inject({
        url: `/submissions/${id}`,
        headers: { authorization: `Bearer student:${user}` },
      });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        type: "https://leetkob.example/problems/submission-not-found",
        status: 404,
      });
    }
  });
});

describe("persistent queue", () => {
  it("preserves source bytes and compares retries to the original source", () => {
    const source = "/* x\0y */ int main(){}";
    const submission = queue.enqueue(
      "lab-a",
      "student-a",
      "try-1",
      source,
      tests,
    );
    expect(queue.findRequest("lab-a", "student-a", "try-1", source)).toEqual(
      submission,
    );
    expect(
      queue.findRequest("lab-a", "student-a", "try-1", "/* x"),
    ).toMatchObject({ matches: false });
    expect(queue.claim(1000, 100)?.source).toBe(source);
  });

  it("renews the lease during a long-running judge attempt", async () => {
    vi.useFakeTimers({ now });
    queue.enqueue("lab-a", "student-a", "try-1", "code", tests);
    let complete: (value: typeof result) => void = () => {
      throw new Error("Judge was not started");
    };
    const judging = judgeNextSubmission(
      queue,
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(61_000);
    expect(queue.claim(Date.now(), 100)).toBeUndefined();
    complete(result);
    await expect(judging).resolves.toBe(true);
  });

  it("reclaims a crashed worker's lease and discards its stale result", () => {
    queue.enqueue("lab-a", "student-a", "try-1", "code", tests);
    const before = queue.claim(1000, 100);
    expect(before).toBeDefined();
    expect(queue.claim(1099, 100)).toBeUndefined();
    const worker = new SqliteSubmissionQueue(
      join(directory, "submissions.sqlite"),
    );
    try {
      const reclaimed = worker.claim(1100, 100);
      expect(reclaimed?.id).toBe(before?.id);
      if (!before || !reclaimed)
        throw new Error("Expected a claim and a reclaim");

      expect(queue.complete(before, { verdict: "CE", tests: [] })).toBe(false);
      expect(worker.complete(reclaimed, result)).toBe(true);
      expect(worker.complete(reclaimed, { verdict: "CE", tests: [] })).toBe(
        false,
      );
      expect(queue.claim(1200, 100)).toBeUndefined();
      expect(queue.read(reclaimed.id, "student-a")).toMatchObject({
        status: "judged",
        result,
      });
    } finally {
      worker.close();
    }
  });

  it("leaves an infrastructure failure available for retry after its lease", async () => {
    const item = queue.enqueue("lab-a", "student-a", "try-1", "code", tests);
    await expect(
      judgeNextSubmission(queue, () =>
        Promise.reject(new Error("sandbox unavailable")),
      ),
    ).rejects.toThrow("sandbox unavailable");
    expect(queue.read(item.id, "student-a")).toMatchObject({
      status: "running",
    });
    expect(queue.claim(Date.now() + 60_000, 100)).toMatchObject({
      id: item.id,
    });
  });
});
