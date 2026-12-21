import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const admin = { authorization: "Bearer admin:synthetic-admin" };
const ta = { authorization: "Bearer ta:synthetic-ta" };
const peer = { authorization: "Bearer ta:destination-ta" };
const student = { authorization: "Bearer student:synthetic-student" };
const now = new Date("2026-12-01T00:00:00.000Z");
const definition = {
  title: "Echo sample",
  statement: "Print the given value.",
  deadline: "2026-12-10T00:00:00.000Z",
  tests: [{ input: "5\n", expectedOutput: "5\n" }],
  constraints: [{ id: "no-array", text: "Do not use an array.", deduction: 2 }],
  outputComparison: "ignore-trailing-whitespace",
};
let directory: string;
let db: DatabaseSync;
let store: SqliteLabRepository;
let queue: SqliteSubmissionQueue;
let app: ReturnType<typeof buildApp>;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-catalog-extended-"));
  const filename = join(directory, "judge.sqlite");
  store = new SqliteLabRepository(filename);
  queue = new SqliteSubmissionQueue(filename);
  db = new DatabaseSync(filename);
  store.assignTaToClass("synthetic-ta", "origin");
  store.assignTaToClass("synthetic-ta", "destination");
  store.assignTaToClass("destination-ta", "destination");
  store.assignTaToClass("outside-ta", "outside");
  store.enrollStudent("synthetic-student", "origin");
  store.enrollStudent("synthetic-student", "destination");
  app = buildApp({
    store,
    queue,
    reviews: queue.reviews,
    identityDatabasePath: filename,
    classDatabasePath: filename,
    now: () => now,
  });
});

afterEach(async () => {
  await app.close();
  db.close();
  queue.close();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

function problem(
  response: {
    statusCode: number;
    headers: Record<string, string>;
    json<T>(): T;
  },
  status: number,
  slug: string,
) {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain(
    "application/problem+json",
  );
  expect(response.json<{ type: string }>().type).toMatch(
    new RegExp(`/${slug}$`),
  );
}

function seedLab(
  id: string,
  classId: string,
  title: string,
  deadline: string,
  published = false,
) {
  store.seedLab({
    id,
    classId,
    title,
    deadline: new Date(deadline),
    pendingReviewCount: 0,
    publishedAt: published ? now : null,
    publishedBy: published ? "synthetic-ta" : null,
  });
}

describe("lab catalog and template lifecycle", () => {
  it("clones a legacy lab across assigned classes with independent tests, rubric and submissions", async () => {
    const legacy = await app.inject({
      url: "/classes/origin/labs",
      method: "POST",
      headers: ta,
      payload: definition,
    });
    expect(legacy.statusCode).toBe(201);
    const { id: originalId } = legacy.json<{ id: string }>();
    expect(legacy.headers.location).toBe(`/labs/${originalId}`);
    queue.enqueue(
      originalId,
      "synthetic-student",
      "synthetic-key",
      "int main(){}",
      [],
    );
    const created = await app.inject({
      url: "/lab-templates",
      method: "POST",
      headers: ta,
      payload: { labId: originalId },
    });
    expect(created.statusCode).toBe(201);
    const template = created.json<{
      id: string;
      definition: Record<string, unknown>;
    }>();
    expect(template.definition).toEqual({ ...definition, deadline: "" });
    expect(
      (await app.inject({ url: "/lab-templates?q=ECHO", headers: ta })).json(),
    ).toMatchObject({
      items: [{ id: template.id, classId: "origin" }],
      nextCursor: null,
    });
    expect(
      (await app.inject({ url: "/lab-templates", headers: peer })).json(),
    ).toEqual({ items: [], nextCursor: null });
    problem(
      await app.inject({
        url: "/classes/outside/lab-drafts",
        method: "POST",
        headers: ta,
        payload: { templateId: template.id },
      }),
      404,
      "class-not-found",
    );
    problem(
      await app.inject({
        url: "/classes/destination/lab-drafts",
        method: "POST",
        headers: peer,
        payload: { templateId: template.id },
      }),
      404,
      "draft-not-found",
    );
    problem(
      await app.inject({
        url: "/lab-templates",
        method: "POST",
        headers: peer,
        payload: { labId: originalId },
      }),
      404,
      "lab-not-found",
    );

    const clone = await app.inject({
      url: "/classes/destination/lab-drafts",
      method: "POST",
      headers: ta,
      payload: { templateId: template.id },
    });
    expect(clone.statusCode).toBe(201);
    const draft = clone.json<{
      id: string;
      classId: string;
      version: number;
      definition: unknown;
    }>();
    expect(draft).toMatchObject({
      classId: "destination",
      version: 1,
      definition: template.definition,
    });
    const revised = {
      ...definition,
      title: "Destination copy",
      tests: [{ input: "8\n", expectedOutput: "8\n" }],
      constraints: [
        { id: "no-array", text: "Do not use an array.", deduction: 1 },
      ],
    };
    expect(
      (
        await app.inject({
          url: `/lab-drafts/${draft.id}`,
          method: "PATCH",
          headers: ta,
          payload: { expectedVersion: 1, definition: revised },
        })
      ).statusCode,
    ).toBe(200);
    const opened = await app.inject({
      url: `/lab-drafts/${draft.id}/open`,
      method: "POST",
      headers: ta,
      payload: { expectedVersion: 2 },
    });
    expect(opened.statusCode, opened.body).toBe(200);
    const { id: clonedId } = opened.json<{ id: string }>();
    expect(clonedId).not.toBe(originalId);
    expect(store.findLab(originalId)).toMatchObject({
      title: definition.title,
      tests: definition.tests,
      constraints: definition.constraints,
    });
    expect(store.findLab(clonedId)).toMatchObject({
      classId: "destination",
      title: revised.title,
      tests: revised.tests,
      constraints: revised.constraints,
    });
    expect(
      db
        .prepare("SELECT COUNT(*) AS count FROM submissions WHERE lab_id = ?")
        .get(clonedId),
    ).toEqual({ count: 0 });
    expect(
      db
        .prepare("SELECT COUNT(*) AS count FROM submissions WHERE lab_id = ?")
        .get(originalId),
    ).toEqual({ count: 1 });
    const listed = (
      await app.inject({ url: "/lab-templates", headers: ta })
    ).json<{ items: { definition: unknown }[] }>();
    expect(listed.items[0]?.definition).toEqual(template.definition);

    const removed = await app.inject({
      url: "/admin/classes/origin/ta/synthetic-ta",
      method: "DELETE",
      headers: admin,
    });
    expect(removed.statusCode).toBe(204);
    expect(
      (await app.inject({ url: "/lab-templates", headers: ta })).json(),
    ).toEqual({ items: [], nextCursor: null });
    problem(
      await app.inject({
        url: "/classes/destination/lab-drafts",
        method: "POST",
        headers: ta,
        payload: { templateId: template.id },
      }),
      404,
      "draft-not-found",
    );
  });

  it("filters across visible labs by title, state and inclusive deadline without exposing drafts or tests", async () => {
    seedLab("closed", "origin", "Echo late", "2026-11-30T00:00:00.000Z");
    seedLab(
      "published",
      "destination",
      "Echo published",
      "2026-11-29T00:00:00.000Z",
      true,
    );
    seedLab("open", "origin", "Echo open", "2026-12-10T00:00:00.000Z");
    seedLab("outside", "outside", "Echo private", "2026-12-10T00:00:00.000Z");
    const draft = await app.inject({
      url: "/classes/origin/lab-drafts",
      method: "POST",
      headers: ta,
      payload: { definition },
    });
    expect(draft.statusCode).toBe(201);
    const view = await app.inject({
      url: "/me/labs?q=%20ECHO%20&dueBefore=2026-11-30",
      headers: student,
    });
    expect(view.json()).toEqual({
      items: [
        {
          id: "published",
          classId: "destination",
          title: "Echo published",
          deadline: "2026-11-29T00:00:00.000Z",
          status: "published",
        },
        {
          id: "closed",
          classId: "origin",
          title: "Echo late",
          deadline: "2026-11-30T00:00:00.000Z",
          status: "closed",
        },
      ],
      nextCursor: null,
    });
    expect(
      (
        await app.inject({
          url: "/classes/origin/labs?status=draft",
          headers: student,
        })
      ).json(),
    ).toEqual({
      items: [],
      nextCursor: null,
      availableTopics: [],
      progress: {
        easy: { ac: 0, total: 0 },
        medium: { ac: 0, total: 0 },
        hard: { ac: 0, total: 0 },
        unclassified: { ac: 0, total: 2 },
      },
    });
    expect(
      (
        await app.inject({
          url: "/classes/origin/labs?status=draft",
          headers: ta,
        })
      ).json(),
    ).toMatchObject({ items: [{ title: definition.title, status: "draft" }] });
    problem(
      await app.inject({ url: "/classes/outside/labs", headers: student }),
      404,
      "class-not-found",
    );
    problem(
      await app.inject({ url: "/lab-templates", headers: student }),
      403,
      "ta-role-required",
    );
    for (const query of [
      "status=unknown",
      "status=open&status=closed",
      "dueBefore=not-a-date",
      "q=a&q=b",
      `q=${"a".repeat(201)}`,
    ]) {
      problem(
        await app.inject({ url: `/me/labs?${query}`, headers: student }),
        400,
        "invalid-lab",
      );
    }
  });

  it("uses a stable cursor for labs that share a deadline", async () => {
    for (let index = 0; index < 26; index++) {
      seedLab(
        `a-${String(index).padStart(2, "0")}`,
        "origin",
        `Echo ${index}`,
        definition.deadline,
      );
    }
    const first = (
      await app.inject({
        url: "/classes/origin/labs?status=open",
        headers: student,
      })
    ).json<{ items: { id: string }[]; nextCursor: string }>();
    expect(first.items).toHaveLength(25);
    expect(first.items[0]?.id).toBe("a-00");
    expect(first.items.at(-1)?.id).toBe("a-24");
    const query = new URLSearchParams({
      status: "open",
      cursor: first.nextCursor,
    });
    expect(
      (
        await app.inject({
          url: `/classes/origin/labs?${query}`,
          headers: student,
        })
      ).json(),
    ).toMatchObject({ items: [{ id: "a-25" }], nextCursor: null });
  });

  it("validates blank and expired drafts and refuses to mutate a draft in an archived class", async () => {
    const blank = await app.inject({
      url: "/classes/destination/lab-drafts",
      method: "POST",
      headers: ta,
      payload: {},
    });
    expect(blank.json()).toMatchObject({
      version: 1,
      definition: { title: "", deadline: "", tests: [], constraints: [] },
    });
    const { id } = blank.json<{ id: string }>();
    problem(
      await app.inject({
        url: "/lab-templates",
        method: "POST",
        headers: ta,
        payload: { draftId: id },
      }),
      400,
      "invalid-lab",
    );
    problem(
      await app.inject({
        url: `/lab-drafts/${id}/open`,
        method: "POST",
        headers: ta,
        payload: { expectedVersion: 0 },
      }),
      400,
      "invalid-lab",
    );
    problem(
      await app.inject({
        url: `/lab-drafts/${id}`,
        method: "PATCH",
        headers: ta,
        payload: {
          expectedVersion: 1,
          definition: { ...definition, outputComparison: "prefix" },
        },
      }),
      400,
      "invalid-lab",
    );
    const expired = await app.inject({
      url: `/lab-drafts/${id}`,
      method: "PATCH",
      headers: ta,
      payload: {
        expectedVersion: 1,
        definition: { ...definition, deadline: now.toISOString() },
      },
    });
    expect(expired.statusCode).toBe(200);
    problem(
      await app.inject({
        url: `/lab-drafts/${id}/open`,
        method: "POST",
        headers: ta,
        payload: { expectedVersion: 2 },
      }),
      400,
      "invalid-lab",
    );
    const template = await app.inject({
      url: "/lab-templates",
      method: "POST",
      headers: ta,
      payload: { draftId: id },
    });
    expect(template.statusCode).toBe(201);
    expect(template.json()).toMatchObject({
      classId: "destination",
      title: definition.title,
    });
    const setup = await app.inject({
      url: `/lab-drafts/${id}`,
      method: "PATCH",
      headers: ta,
      payload: { expectedVersion: 2, definition },
    });
    expect(setup.statusCode).toBe(200);
    const archived = await app.inject({
      url: "/admin/classes/destination",
      method: "PATCH",
      headers: admin,
      payload: { status: "archived" },
    });
    expect(archived.statusCode).toBe(200);
    problem(
      await app.inject({
        url: `/lab-drafts/${id}/open`,
        method: "POST",
        headers: ta,
        payload: { expectedVersion: 3 },
      }),
      409,
      "class-archived",
    );
    problem(
      await app.inject({
        url: `/lab-drafts/${id}`,
        method: "PATCH",
        headers: ta,
        payload: { expectedVersion: 3, definition },
      }),
      409,
      "draft-version-conflict",
    );
    problem(
      await app.inject({
        url: "/classes/destination/lab-drafts",
        method: "POST",
        headers: ta,
        payload: { definition },
      }),
      409,
      "class-archived",
    );
    expect(
      (await app.inject({ url: `/lab-drafts/${id}`, headers: ta })).json(),
    ).toMatchObject({ id, version: 3, openedLabId: null });
  });
});

it("keeps normalized classification through preview, open, detail and templates", async () => {
  const metadata = { difficulty: "hard", topics: ["Đồ thị", "DP"] };
  const draft = await app.inject({
    url: "/classes/origin/lab-drafts",
    method: "POST",
    headers: ta,
    payload: {
      definition: {
        ...definition,
        difficulty: "hard",
        topics: ["  Đồ   thị ", "đồ thị", "", "DP"],
      },
    },
  });
  expect(draft.json()).toMatchObject({ definition: metadata });
  const url = "/lab-drafts/" + draft.json<{ id: string }>().id;
  for (const headers of [student, peer, admin]) {
    problem(
      await app.inject({ url: url + "/student-preview", headers }),
      404,
      "draft-not-found",
    );
  }
  expect(
    (await app.inject({ url: url + "/student-preview", headers: ta })).json(),
  ).toMatchObject(metadata);
  expect(
    (
      await app.inject({ url: "/classes/origin/labs", headers: student })
    ).json(),
  ).toMatchObject({ availableTopics: [] });
  expect(
    (
      await app.inject({ url: "/classes/origin/labs?topic=dp", headers: ta })
    ).json(),
  ).toMatchObject({
    items: [metadata],
    availableTopics: metadata.topics,
  });
  const opened = await app.inject({
    url: url + "/open",
    headers: ta,
    method: "POST",
    payload: { expectedVersion: 1 },
  });
  const labId = opened.json<{ id: string }>().id;
  expect(
    (await app.inject({ url: "/labs/" + labId, headers: student })).json(),
  ).toMatchObject(metadata);
  expect(
    (
      await app.inject({
        url: "/lab-templates",
        headers: ta,
        method: "POST",
        payload: { labId },
      })
    ).json(),
  ).toMatchObject({ definition: metadata });
});

it("filters before paging and reports whole-class progress using only the student's last receipt", async () => {
  for (let i = 0; i < 26; i++)
    seedLab("old" + i, "origin", "Echo", "2026-12-09T00:00:00.000Z");
  seedLab("other", "destination", "Echo", definition.deadline);
  const url = "/classes/origin/labs";
  const metadata = { difficulty: "easy", topics: ["Đồ thị"] };
  const created = await app.inject({
    url,
    headers: ta,
    method: "POST",
    payload: { ...definition, ...metadata },
  });
  expect(created.statusCode).toBe(201);
  const { id } = created.json<{ id: string }>();
  const list = async (query: string) =>
    (await app.inject({ url: url + "?" + query, headers: student })).json();
  const judge = (verdict: "AC" | "WA") => {
    const claim = queue.claim(now.getTime(), 60000);
    if (!claim) throw new Error("Missing claim");
    expect(queue.complete(claim, { verdict, tests: [{ verdict }] })).toBe(true);
  };
  queue.enqueue(id, "synthetic-student", "first", "int main(){}", []);
  judge("AC");
  const progress = {
    easy: { ac: 1, total: 1 },
    medium: { ac: 0, total: 0 },
    hard: { ac: 0, total: 0 },
    unclassified: { ac: 0, total: 26 },
  };
  expect(
    await list(
      "difficulty=easy&topic=ĐỒ%20%20THỊ&q=sample&status=open&dueBefore=2026-12-10",
    ),
  ).toMatchObject({ items: [{ id, ...metadata }], nextCursor: null, progress });
  expect(await list("topic=DP")).toEqual({
    items: [],
    nextCursor: null,
    availableTopics: metadata.topics,
    progress,
  });
  expect(await list("difficulty=unclassified")).toMatchObject({
    progress,
    nextCursor: "2026-12-09T00:00:00.000Z:old8",
  });
  queue.enqueue(id, "synthetic-student", "second", "int main(){}", []);
  expect(await list("")).toMatchObject({
    progress: { easy: { ac: 0, total: 1 } },
  });
  judge("WA");
  expect(await list("")).toMatchObject({
    progress: { easy: { ac: 0, total: 1 } },
  });
});

it("rejects invalid classification in definitions and filters", async () => {
  for (const metadata of [
    { difficulty: "unclassified" },
    { topics: "math" },
    { topics: [2] },
    { topics: ["a".repeat(201)] },
  ]) {
    const body = { ...definition, ...metadata };
    for (const [suffix, payload] of [
      ["labs", body],
      ["lab-drafts", { definition: body }],
    ] as const)
      problem(
        await app.inject({
          url: "/classes/origin/" + suffix,
          headers: ta,
          method: "POST",
          payload,
        }),
        400,
        "invalid-lab",
      );
  }
  for (const query of ["difficulty=unknown", "topic=a&topic=b"])
    problem(
      await app.inject({
        url: "/classes/origin/labs?" + query,
        headers: student,
      }),
      400,
      "invalid-lab",
    );
});
