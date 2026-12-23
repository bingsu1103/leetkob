import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import type { JudgeResult } from "../backend/src/judging/domain/judge.model.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const now = new Date("2026-12-01T00:00:00.000Z");
const later = "2026-12-03T00:00:00.000Z";
const earlier = "2026-11-30T00:00:00.000Z";
let directory: string;
let store: SqliteLabRepository;
let queue: SqliteSubmissionQueue;
let app: ReturnType<typeof buildApp>;
let sequence: number;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-progress-"));
  const path = join(directory, "judge.sqlite");
  store = new SqliteLabRepository(path);
  queue = new SqliteSubmissionQueue(path);
  sequence = 0;
  for (const [id, classId, deadline, publishedAt] of [
    ["lab-open", "class-a", later, null],
    ["lab-closed", "class-a", earlier, null],
    ["lab-published", "class-a", earlier, earlier],
    ["lab-other", "class-b", later, null],
  ] as const)
    store.seedLab({
      id,
      classId,
      title: `Title ${id}`,
      deadline: new Date(deadline),
      pendingReviewCount: 0,
      publishedAt: publishedAt === null ? null : new Date(publishedAt),
      publishedBy: publishedAt === null ? null : "ta-a",
    });
  store.assignTaToClass("ta-a", "class-a");
  store.assignTaToClass("ta-b", "class-b");
  for (const student of ["student-a", "student-b"])
    store.enrollStudent(student, "class-a");
  store.enrollStudent("student-c", "class-b");
  app = buildApp({
    store,
    queue,
    reviews: queue.reviews,
    now: () => now,
    classDatabasePath: path,
    identityDatabasePath: path,
  });
});

afterEach(async () => {
  await app.close();
  queue.close();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

function submit(
  labId: string,
  studentId: string,
  verdict?: JudgeResult["verdict"],
) {
  queue.enqueue(labId, studentId, `k-${++sequence}`, "int main(){}", []);
  if (!verdict) return;
  const claim = queue.claim(now.getTime(), 60_000);
  if (!claim) throw new Error("Fixture job did not queue");
  queue.complete(claim, { verdict, tests: [] });
}

const get = (url: string, identity?: string) =>
  app.inject({
    url,
    headers: identity ? { authorization: `Bearer ${identity}` } : {},
  });

it("reports each opened lab once from the student's last receipt", async () => {
  submit("lab-open", "student-a", "AC");
  submit("lab-open", "student-a");
  submit("lab-published", "student-b", "AC");
  const response = await get("/me/progress", "student:student-a");
  expect(response.statusCode).toBe(200);
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.json()).toEqual({
    items: [
      {
        labId: "lab-closed",
        classId: "class-a",
        title: "Title lab-closed",
        deadline: earlier,
        status: "closed",
        attempt: "missing",
      },
      {
        labId: "lab-published",
        classId: "class-a",
        title: "Title lab-published",
        deadline: earlier,
        status: "published",
        attempt: "missing",
      },
      {
        labId: "lab-open",
        classId: "class-a",
        title: "Title lab-open",
        deadline: later,
        status: "open",
        attempt: "pending",
      },
    ],
  });
});

it("distinguishes accepted from judged but not accepted", async () => {
  submit("lab-closed", "student-a", "AC");
  submit("lab-closed", "student-a", "WA");
  submit("lab-published", "student-a", "AC");
  const { items } = (await get("/me/progress", "student:student-a")).json<{
    items: { labId: string; attempt: string }[];
  }>();
  expect(items.map(({ labId, attempt }) => [labId, attempt])).toEqual([
    ["lab-closed", "not-accepted"],
    ["lab-published", "accepted"],
    ["lab-open", "missing"],
  ]);
});

it("gives an assigned TA every student, including one who never submitted", async () => {
  submit("lab-open", "student-a", "AC");
  submit("lab-closed", "student-a", "WA");
  const response = await get("/classes/class-a/progress", "ta:ta-a");
  expect(response.statusCode).toBe(200);
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.json()).toEqual({
    students: [
      { id: "student-a", displayName: "student-a", submitted: 2, accepted: 1 },
      { id: "student-b", displayName: "student-b", submitted: 0, accepted: 0 },
    ],
    labs: [
      {
        labId: "lab-closed",
        title: "Title lab-closed",
        deadline: earlier,
        status: "closed",
        missing: ["student-b"],
      },
      {
        labId: "lab-published",
        title: "Title lab-published",
        deadline: earlier,
        status: "published",
        missing: ["student-a", "student-b"],
      },
      {
        labId: "lab-open",
        title: "Title lab-open",
        deadline: later,
        status: "open",
        missing: ["student-b"],
      },
    ],
  });
});

it("shows account names instead of internal IDs", async () => {
  const admin = { authorization: "Bearer admin:fixture-admin" };
  const created = await app.inject({
    url: "/admin/accounts",
    method: "POST",
    headers: admin,
    payload: {
      username: "progress-student",
      displayName: "Sinh viên mẫu",
      role: "student",
    },
  });
  const { account } = created.json<{ account: { id: string } }>();
  store.enrollStudent(account.id, "class-b");
  store.enrollStudent("Ánh", "class-b");
  store.enrollStudent("Bảo", "class-b");
  const { students } = (
    await get("/classes/class-b/progress", "ta:ta-b")
  ).json<{ students: { id: string; displayName: string }[] }>();
  // Vietnamese order, not the order of the bytes.
  expect(students.map(({ displayName }) => displayName)).toEqual([
    "Ánh",
    "Bảo",
    "Sinh viên mẫu",
    "student-c",
  ]);
  expect(students).toContainEqual({
    id: account.id,
    displayName: "Sinh viên mẫu",
    submitted: 0,
    accepted: 0,
  });
});

it("keeps progress inside the caller's role and classes", async () => {
  for (const [url, identity, status, type] of [
    ["/me/progress", undefined, 401, "authentication-required"],
    ["/me/progress", "ta:ta-a", 403, "student-role-required"],
    ["/classes/class-a/progress", undefined, 401, "authentication-required"],
    ["/classes/class-a/progress", "student:student-a", 403, "ta-role-required"],
    ["/classes/class-a/progress", "ta:ta-b", 404, "class-not-found"],
    ["/classes/unknown/progress", "ta:ta-b", 404, "class-not-found"],
  ] as const) {
    const response = await get(url, identity);
    expect(response.statusCode, url).toBe(status);
    expect(response.headers["content-type"]).toContain(
      "application/problem+json",
    );
    expect(response.json<{ type: string }>().type).toContain(type);
  }
  expect((await get("/me/progress", "student:student-c")).json()).toMatchObject(
    { items: [{ labId: "lab-other" }] },
  );
});
