import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SqliteIdentityRepository } from "../backend/src/identity/infrastructure/sqlite-identity.repository.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { buildApp } from "./helpers/app.js";

it("links a legacy student by role while preserving their class membership and public account ID", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-legacy-"));
  const database = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(database);
  store.enrollStudent("same-legacy", "legacy-student-class");
  store.assignTaToClass("same-legacy", "legacy-ta-class");
  const app = buildApp({
    store,
    classDatabasePath: database,
    identityDatabasePath: database,
  });
  const admin = { authorization: "Bearer admin:legacy-fixture" };
  try {
    const account = await app.inject({
      url: "/admin/accounts",
      method: "POST",
      headers: admin,
      payload: {
        username: "linked-student",
        displayName: "Sinh viên được liên kết",
        role: "student",
      },
    });
    const {
      account: { id },
      activationCode,
    } = account.json<{ account: { id: string }; activationCode: string }>();
    const link = await app.inject({
      url: `/admin/accounts/${id}/legacy-identity`,
      method: "PUT",
      headers: admin,
      payload: { legacyId: "same-legacy" },
    });
    expect(link.statusCode).toBe(204);
    const identities = new SqliteIdentityRepository(database);
    try {
      const aliases = ["linked-student", "Sinh viên được liên kết"];
      expect(identities.studentAliases(id)).toEqual(aliases);
      expect(identities.studentAliases("same-legacy")).toEqual(aliases);
      expect(identities.studentAliases("outside-fixture")).toEqual([]);
    } finally {
      identities.close();
    }
    const password = "synthetic-legacy-passphrase";
    await app.inject({
      url: "/auth/activate",
      method: "POST",
      payload: { code: activationCode, password },
    });
    const session = await app.inject({
      url: "/auth/sessions",
      method: "POST",
      payload: { username: "linked-student", password },
    });
    expect(session.json()).toMatchObject({ id, role: "student" });
    const cookie = session.headers["set-cookie"]?.split(";", 1)[0] ?? "";
    const classes = await app.inject({ url: "/classes", headers: { cookie } });
    expect(classes.json()).toMatchObject({
      items: [{ id: "legacy-student-class" }],
    });
    expect(
      (
        await app.inject({
          url: "/classes/legacy-ta-class",
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(404);
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
