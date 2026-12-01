import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { buildApp } from "./helpers/app.js";

const admin = { authorization: "Bearer admin:fixture-admin" };

it("previews and commits a roster transactionally without duplicating rows on retry", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-roster-"));
  const database = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(database);
  store.assignTaToClass("fixture-ta", "roster-class");
  const app = buildApp({
    store,
    identityDatabasePath: database,
    classDatabasePath: database,
  });
  try {
    const account = await app.inject({
      url: "/admin/accounts",
      method: "POST",
      headers: admin,
      payload: {
        username: "student-example",
        displayName: "Student example",
        role: "student",
      },
    });
    const {
      account: { id },
    } = account.json<{ account: { id: string } }>();
    const url = "/classes/roster-class/roster-imports";
    const invalid = await app.inject({
      url: url + "/preview",
      method: "POST",
      headers: admin,
      payload: {
        csv: "username\r\nstudent-example\r\nunknown-student\r\nstudent-example",
      },
    });
    expect(invalid.statusCode).toBe(201);
    const bad = invalid.json<{ previewId: string; rows: unknown[] }>();
    expect(bad.rows).toMatchObject([
      { line: 2, status: "ready" },
      { line: 3, status: "unknown-account", blocking: true },
      { line: 4, status: "duplicate", blocking: true },
    ]);
    expect(
      (
        await app.inject({
          url: `${url}/${bad.previewId}/commit`,
          method: "POST",
          headers: admin,
        })
      ).statusCode,
    ).toBe(409);
    expect(store.isStudentEnrolled(id, "roster-class")).toBe(false);

    const ready = await app.inject({
      url: url + "/preview",
      method: "POST",
      headers: admin,
      payload: { csv: '\uFEFFusername\r\n"student-example"\r\n' },
    });
    const { previewId } = ready.json<{ previewId: string }>();
    const commit = {
      url: `${url}/${previewId}/commit`,
      method: "POST" as const,
      headers: admin,
    };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await app.inject(commit);
      expect(result.statusCode).toBe(200);
      expect(result.json()).toEqual({ inserted: 1, skipped: 0 });
    }
    expect(store.isStudentEnrolled(id, "roster-class")).toBe(true);

    await app.inject({
      url: `/classes/roster-class/students/${id}`,
      method: "DELETE",
      headers: { authorization: "Bearer ta:fixture-ta" },
    });
    expect(store.isStudentEnrolled(id, "roster-class")).toBe(false);
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
