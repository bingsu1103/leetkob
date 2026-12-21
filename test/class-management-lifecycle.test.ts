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
const student = { authorization: "Bearer student:synthetic-student" };
let directory: string;
let database: DatabaseSync;
let store: SqliteLabRepository;
let queue: SqliteSubmissionQueue;
let app: ReturnType<typeof buildApp>;
let clock: Date;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-classes-lifecycle-"));
  const filename = join(directory, "judge.sqlite");
  store = new SqliteLabRepository(filename);
  queue = new SqliteSubmissionQueue(filename);
  database = new DatabaseSync(filename);
  clock = new Date("2026-12-01T00:00:00.000Z");
  app = buildApp({
    store,
    queue,
    reviews: queue.reviews,
    identityDatabasePath: filename,
    classDatabasePath: filename,
    now: () => clock,
  });
});

afterEach(async () => {
  await app.close();
  database.close();
  queue.close();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

async function createTerm(name = "Synthetic term") {
  const response = await app.inject({
    url: "/admin/terms",
    method: "POST",
    headers: admin,
    payload: { name },
  });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ id: string; name: string; status: string }>();
}

async function createClass(termId: string, name = "Synthetic class") {
  const response = await app.inject({
    url: "/admin/classes",
    method: "POST",
    headers: admin,
    payload: { termId, name },
  });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{
    id: string;
    termId: string;
    name: string;
    status: string;
  }>();
}

function archive(url: string) {
  return app.inject({
    url,
    method: "PATCH",
    headers: admin,
    payload: { status: "archived" },
  });
}

async function account(username: string, role: "ta" | "student") {
  const response = await app.inject({
    url: "/admin/accounts",
    method: "POST",
    headers: admin,
    payload: { username, displayName: `Synthetic ${role}`, role },
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ account: { id: string } }>().account.id;
}

function expectProblem(
  response: {
    statusCode: number;
    headers: Record<string, string>;
    json<T>(): T;
  },
  status: number,
  type: string,
) {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain(
    "application/problem+json",
  );
  expect(response.json<{ type: string }>().type).toMatch(
    new RegExp(`/${type}$`),
  );
}

describe("class lifecycle", () => {
  it("paginates terms and term-scoped classes and validates filters", async () => {
    const main = await createTerm("  Main term  ");
    expect(main.name).toBe("Main term");
    const renamed = await app.inject({
      url: `/admin/terms/${main.id}`,
      method: "PATCH",
      headers: admin,
      payload: { name: "  Renamed term  " },
    });
    expect(renamed.json()).toEqual({ ...main, name: "Renamed term" });
    const terms = database.prepare(
      "INSERT INTO classroom_terms VALUES (?, ?, 'active')",
    );
    const classes = database.prepare(
      "INSERT INTO classroom_classes VALUES (?, ?, ?, 'active')",
    );
    for (let index = 0; index < 26; index++) {
      terms.run(`term-${index.toString().padStart(2, "0")}`, `Term ${index}`);
      classes.run(
        `class-${index.toString().padStart(2, "0")}`,
        main.id,
        `Class ${index}`,
      );
    }
    classes.run("outside-class", "term-00", "Outside main term");

    const firstTerms = (
      await app.inject({ url: "/admin/terms", headers: admin })
    ).json<{ items: { id: string }[]; nextCursor: string }>();
    expect(firstTerms.items).toHaveLength(25);
    const secondTerms = (
      await app.inject({
        url: `/admin/terms?cursor=${encodeURIComponent(firstTerms.nextCursor)}`,
        headers: admin,
      })
    ).json<{ items: { id: string }[]; nextCursor: null }>();
    expect(secondTerms.items).toHaveLength(2);
    expect(secondTerms.nextCursor).toBeNull();
    expect(
      new Set([...firstTerms.items, ...secondTerms.items].map(({ id }) => id))
        .size,
    ).toBe(27);

    const filter = new URLSearchParams({ termId: main.id });
    const firstClasses = (
      await app.inject({ url: `/classes?${filter}`, headers: admin })
    ).json<{ items: { id: string; termId: string }[]; nextCursor: string }>();
    expect(firstClasses.items).toHaveLength(25);
    expect(firstClasses.items.every(({ termId }) => termId === main.id)).toBe(
      true,
    );
    filter.set("cursor", firstClasses.nextCursor);
    expect(
      (await app.inject({ url: `/classes?${filter}`, headers: admin })).json(),
    ).toMatchObject({
      items: [{ id: "class-25", termId: main.id }],
      nextCursor: null,
    });

    expectProblem(
      await app.inject({ url: "/admin/terms", headers: ta }),
      403,
      "admin-role-required",
    );
    expectProblem(
      await app.inject({
        url: "/admin/terms?cursor=a&cursor=b",
        headers: admin,
      }),
      400,
      "invalid-class",
    );
    expectProblem(
      await app.inject({ url: "/classes?termId=a&termId=b", headers: admin }),
      400,
      "invalid-class",
    );
    expectProblem(
      await app.inject({
        url: `/admin/terms/${main.id}`,
        method: "PATCH",
        headers: admin,
        payload: { status: "deleted" },
      }),
      400,
      "invalid-class",
    );
    expectProblem(
      await app.inject({
        url: "/admin/terms/missing",
        method: "PATCH",
        headers: admin,
        payload: { name: "New name" },
      }),
      404,
      "term-not-found",
    );
  });

  it("preserves archival history and blocks until a lab closes and its appeal window expires", async () => {
    const term = await createTerm();
    const entry = await createClass(term.id);
    const other = await createClass(term.id, "Other class");
    store.assignTaToClass("synthetic-ta", entry.id);
    store.seedLab({
      id: "pending-lab",
      classId: entry.id,
      title: "Synthetic lab",
      deadline: new Date("2026-11-30T23:00:00.000Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
    expectProblem(
      await archive(`/admin/classes/${entry.id}`),
      409,
      "class-archive-pending",
    );
    expectProblem(
      await archive(`/admin/terms/${term.id}`),
      409,
      "class-archive-pending",
    );
    expect(
      (
        await app.inject({
          url: "/labs/pending-lab/publish",
          method: "POST",
          headers: ta,
        })
      ).statusCode,
    ).toBe(200);

    clock = new Date("2026-12-07T23:59:59.999Z");
    expectProblem(
      await archive(`/admin/classes/${entry.id}`),
      409,
      "class-archive-pending",
    );
    clock = new Date("2026-12-08T00:00:00.000Z");
    const archived = await archive(`/admin/terms/${term.id}`);
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toEqual({ ...term, status: "archived" });
    expect(
      (await app.inject({ url: `/classes/${entry.id}`, headers: ta })).json(),
    ).toEqual({ ...entry, status: "archived" });
    expect(
      (
        await app.inject({ url: `/classes/${other.id}`, headers: admin })
      ).json(),
    ).toEqual({ ...other, status: "archived" });
    expectProblem(
      await app.inject({
        url: `/admin/classes/${entry.id}`,
        method: "PATCH",
        headers: admin,
        payload: { status: "active" },
      }),
      409,
      "class-archived",
    );
    expectProblem(
      await app.inject({
        url: "/admin/classes",
        method: "POST",
        headers: admin,
        payload: { termId: term.id, name: "Another class" },
      }),
      409,
      "class-archived",
    );
  });

  it("revokes TA access immediately and confines a roster preview to its current owner", async () => {
    const term = await createTerm();
    const entry = await createClass(term.id);
    const assistantId = await account("synthetic-assistant", "ta");
    const studentId = await account("roster-student", "student");
    const owner = { authorization: `Bearer ta:${assistantId}` };
    const memberUrl = `/admin/classes/${entry.id}/ta/${assistantId}`;
    store.assignTaToClass("synthetic-ta", entry.id);
    expectProblem(
      await app.inject({ url: memberUrl, method: "PUT", headers: ta }),
      403,
      "admin-role-required",
    );
    expect(
      (await app.inject({ url: memberUrl, method: "PUT", headers: admin }))
        .statusCode,
    ).toBe(204);
    expect(
      (await app.inject({ url: `/classes/${entry.id}`, headers: owner }))
        .statusCode,
    ).toBe(200);
    const roster = `/classes/${entry.id}/roster-imports`;
    const payload = { csv: "username\nroster-student" };
    expectProblem(
      await app.inject({
        url: `${roster}/preview`,
        method: "POST",
        headers: student,
        payload,
      }),
      403,
      "ta-role-required",
    );
    expectProblem(
      await app.inject({
        url: `${roster}/preview`,
        method: "POST",
        headers: { authorization: "Bearer ta:classless" },
        payload,
      }),
      404,
      "class-not-found",
    );
    const preview = await app.inject({
      url: `${roster}/preview`,
      method: "POST",
      headers: owner,
      payload,
    });
    expect(preview.statusCode).toBe(201);
    const { previewId } = preview.json<{ previewId: string }>();
    const commit = `${roster}/${previewId}/commit`;
    expectProblem(
      await app.inject({ url: commit, method: "POST", headers: ta }),
      404,
      "roster-not-found",
    );
    for (let retry = 0; retry < 2; retry++)
      expect(
        (await app.inject({ url: memberUrl, method: "DELETE", headers: admin }))
          .statusCode,
      ).toBe(204);
    expectProblem(
      await app.inject({ url: `/classes/${entry.id}`, headers: owner }),
      404,
      "class-not-found",
    );
    expectProblem(
      await app.inject({ url: commit, method: "POST", headers: owner }),
      404,
      "class-not-found",
    );
    expect(store.isStudentEnrolled(studentId, entry.id)).toBe(false);
    const audits = database
      .prepare(
        "SELECT action FROM classroom_audit WHERE resource_id = ? AND action LIKE 'member_%' ORDER BY id",
      )
      .all(entry.id);
    expect(audits).toEqual([
      { action: "member_added" },
      { action: "member_removed" },
    ]);
  });

  it("rejects expired roster previews and rechecks disabled accounts before commit", async () => {
    const term = await createTerm();
    const entry = await createClass(term.id);
    const studentId = await account("roster-student", "student");
    const previewUrl = `/classes/${entry.id}/roster-imports/preview`;
    expectProblem(
      await app.inject({
        url: previewUrl,
        method: "POST",
        headers: admin,
        payload: { csv: "display_name\nExample" },
      }),
      400,
      "invalid-roster",
    );
    const invalid = await app.inject({
      url: previewUrl,
      method: "POST",
      headers: admin,
      payload: { csv: "username\n!" },
    });
    expect(invalid.json()).toMatchObject({
      rows: [{ line: 2, username: "!", status: "invalid", blocking: true }],
    });
    const preview = await app.inject({
      url: previewUrl,
      method: "POST",
      headers: admin,
      payload: { csv: "username\nroster-student" },
    });
    expect(preview.json()).toMatchObject({
      rows: [{ line: 2, status: "ready" }],
    });
    const { previewId } = preview.json<{ previewId: string }>();
    const commit = `/classes/${entry.id}/roster-imports/${previewId}/commit`;
    const changed = await app.inject({
      url: `/admin/accounts/${studentId}`,
      method: "PATCH",
      headers: admin,
      payload: { active: false },
    });
    expect(changed.statusCode).toBe(200);
    expectProblem(
      await app.inject({ url: commit, method: "POST", headers: admin }),
      409,
      "roster-conflict",
    );
    expect(store.isStudentEnrolled(studentId, entry.id)).toBe(false);
    clock = new Date("2026-12-01T00:30:00.000Z");
    expectProblem(
      await app.inject({ url: commit, method: "POST", headers: admin }),
      404,
      "roster-not-found",
    );
  });
  it("blocks class and term archives while a post-publication appeal stays pending past seven days", async () => {
    const term = await createTerm();
    const entry = await createClass(term.id);
    const constraint = {
      id: "algorithm",
      text: "Use the required algorithm.",
      deduction: 3,
    };
    store.assignTaToClass("synthetic-ta", entry.id);
    store.enrollStudent("synthetic-student", entry.id);
    store.seedLab({
      id: "appeal-lab",
      classId: entry.id,
      title: "Synthetic lab",
      deadline: new Date("2026-11-30T23:00:00.000Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
      constraints: [constraint],
    });
    const source = "int main(){}";
    const { id: submissionId } = queue.enqueue(
      "appeal-lab",
      "synthetic-student",
      "synthetic-key",
      source,
      [],
      [constraint],
    );
    const claim = queue.claim(clock.getTime(), 60_000);
    if (!claim) throw new Error("Expected a synthetic submission claim");
    queue.complete(claim, { verdict: "AC", tests: [] }, [
      {
        constraint: constraint.id,
        verdict: "violation",
        method: "model",
        evidence: [{ line: 1, text: source }],
      },
    ]);
    const review = await app.inject({
      url: `/labs/appeal-lab/reviews/${submissionId}/${constraint.id}`,
      method: "PUT",
      headers: ta,
      payload: {
        decision: "confirm",
        lines: [1],
        reason: "The required algorithm is absent.",
      },
    });
    expect(review.statusCode, review.body).toBe(200);
    expect(
      (
        await app.inject({
          url: "/labs/appeal-lab/publish",
          method: "POST",
          headers: ta,
        })
      ).statusCode,
    ).toBe(200);
    const filed = await app.inject({
      url: `/submissions/${submissionId}/deductions/${constraint.id}/appeals`,
      method: "POST",
      headers: student,
      payload: { reason: "Please review how the deduction applies." },
    });
    expect(filed.statusCode, filed.body).toBe(201);
    const { id: appealId } = filed.json<{ id: string }>();

    clock = new Date("2026-12-09T00:00:00.000Z");
    expectProblem(
      await archive(`/admin/classes/${entry.id}`),
      409,
      "class-archive-pending",
    );
    expectProblem(
      await archive(`/admin/terms/${term.id}`),
      409,
      "class-archive-pending",
    );
    const resolved = await app.inject({
      url: `/appeals/${appealId}/decision`,
      method: "PUT",
      headers: ta,
      payload: {
        decision: "rejected",
        reason: "The evidence supports the deduction.",
        expectedVersion: 1,
      },
    });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect((await archive(`/admin/terms/${term.id}`)).json()).toMatchObject({
      status: "archived",
    });
    expect(
      (
        await app.inject({ url: `/classes/${entry.id}`, headers: student })
      ).json(),
    ).toMatchObject({ status: "archived" });
  });

  it("keeps a draft and its preflight report readable after archiving without accepting new work", async () => {
    const term = await createTerm();
    const entry = await createClass(term.id);
    store.assignTaToClass("synthetic-ta", entry.id);
    const created = await app.inject({
      url: `/classes/${entry.id}/lab-drafts`,
      method: "POST",
      headers: ta,
      payload: {
        definition: {
          title: "Draft",
          statement: "Demo",
          deadline: "",
          tests: [{ input: "", expectedOutput: "" }],
          constraints: [],
        },
      },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json<{ id: string }>();
    const request = (key: string) =>
      app.inject({
        url: `/lab-drafts/${id}/preflight-runs`,
        method: "POST",
        headers: { ...ta, "idempotency-key": key },
        payload: {
          draftVersion: 1,
          referenceSource: "int main() {}",
          incorrectSamples: [],
        },
      });
    const run = await request("before-archive");
    expect(run.statusCode).toBe(202);
    expect((await archive(`/admin/classes/${entry.id}`)).statusCode).toBe(200);
    expectProblem(await request("after-archive"), 409, "class-archived");
    expect((await request("before-archive")).statusCode).toBe(202);
    expect(
      (
        await app.inject({
          url: `/lab-drafts/${id}/preflight-runs/${run.json<{ id: string }>().id}`,
          headers: ta,
        })
      ).statusCode,
    ).toBe(200);
    expectProblem(
      await app.inject({
        url: "/lab-templates",
        method: "POST",
        headers: ta,
        payload: { draftId: id },
      }),
      409,
      "class-archived",
    );
  });

  it("rejects direct legacy lab creation after archiving a class", async () => {
    const term = await createTerm();
    const entry = await createClass(term.id);
    store.assignTaToClass("synthetic-ta", entry.id);
    expect((await archive(`/admin/classes/${entry.id}`)).statusCode).toBe(200);
    const url = `/classes/${entry.id}/labs`;
    expectProblem(
      await app.inject({
        url,
        method: "POST",
        headers: ta,
        payload: {
          title: "Synthetic lab",
          statement: "Echo the input.",
          deadline: "2026-12-20T00:00:00.000Z",
          tests: [{ input: "1", expectedOutput: "1" }],
          constraints: [],
          outputComparison: "exact",
        },
      }),
      409,
      "class-archived",
    );
    expect((await app.inject({ url, headers: ta })).json()).toEqual({
      items: [],
      availableTopics: [],
      nextCursor: null,
    });
  });
});
