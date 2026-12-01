import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { buildApp } from "./helpers/app.js";

function auth(role: string, id: string) {
  return { authorization: `Bearer ${role}:${id}` };
}

function fixture() {
  const folder = mkdtempSync(join(tmpdir(), "leetkob-classes-"));
  const filename = join(folder, "test.sqlite");
  const store = new SqliteLabRepository(filename);
  store.assignTaToClass("same-id", "legacy-a");
  store.enrollStudent("same-id", "legacy-b");
  const app = buildApp({
    store,
    identityDatabasePath: filename,
    classDatabasePath: filename,
  });
  return {
    store,
    app,
    close: async () => {
      await app.close();
      store.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

it("backfills old class membership, preserves role scoping, and conceals another class", async () => {
  const { app, close } = fixture();
  try {
    const ta = await app.inject({
      url: "/classes",
      headers: auth("ta", "same-id"),
    });
    expect(ta.statusCode).toBe(200);
    expect(ta.json()).toMatchObject({
      items: [{ id: "legacy-a", termId: "legacy-term" }],
      nextCursor: null,
    });
    const student = await app.inject({
      url: "/classes",
      headers: auth("student", "same-id"),
    });
    expect(student.json()).toMatchObject({
      items: [{ id: "legacy-b" }],
      nextCursor: null,
    });
    const absent = await app.inject({
      url: "/classes/unknown",
      headers: auth("ta", "same-id"),
    });
    const other = await app.inject({
      url: "/classes/legacy-b",
      headers: auth("ta", "same-id"),
    });
    expect(other.statusCode).toBe(404);
    expect(other.json<{ type: string }>().type).toBe(
      absent.json<{ type: string }>().type,
    );
  } finally {
    await close();
  }
});

it("an administrator starts a term, creates a class and adds a teaching assistant idempotently", async () => {
  const { app, store, close } = fixture();
  try {
    const admin = auth("admin", "test-admin");
    const term = await app.inject({
      url: "/admin/terms",
      method: "POST",
      headers: admin,
      payload: { name: "Học kỳ mới" },
    });
    expect(term.statusCode).toBe(201);
    const termId = term.json<{ id: string }>().id;
    const newClass = await app.inject({
      url: "/admin/classes",
      method: "POST",
      headers: admin,
      payload: { termId, name: "Lập trình C++" },
    });
    expect(newClass.statusCode).toBe(201);
    const classId = newClass.json<{ id: string }>().id;
    const created = await app.inject({
      url: "/admin/accounts",
      method: "POST",
      headers: admin,
      payload: { username: "test-ta", displayName: "TA thử", role: "ta" },
    });
    const id = created.json<{ account: { id: string } }>().account.id;
    const replies = await Promise.all(
      Array.from({ length: 2 }, () =>
        app.inject({
          url: `/admin/classes/${classId}/ta/${id}`,
          method: "PUT",
          headers: admin,
        }),
      ),
    );
    expect(replies.map((response) => response.statusCode)).toEqual([204, 204]);
    expect(store.isTaAssigned(id, classId)).toBe(true);
    const members = await app.inject({
      url: `/classes/${classId}/members`,
      headers: auth("ta", id),
    });
    expect(members.json()).toMatchObject({ items: [{ id, role: "ta" }] });
    expect(
      (
        await app.inject({
          url: `/classes/${classId}/members`,
          headers: auth("student", id),
        })
      ).statusCode,
    ).toBe(403);
  } finally {
    await close();
  }
});
