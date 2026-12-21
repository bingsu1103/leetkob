import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { buildApp } from "./helpers/app.js";

it("keeps drafts private, rejects stale edits and opens the same lab only once", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-drafts-"));
  const database = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(database);
  store.assignTaToClass("test-ta", "draft-class");
  store.enrollStudent("test-student", "draft-class");
  const ta = { authorization: "Bearer ta:test-ta" };
  const student = { authorization: "Bearer student:test-student" };
  const app = buildApp({
    store,
    identityDatabasePath: database,
    classDatabasePath: database,
    now: () => new Date("2026-12-01T00:00:00.000Z"),
  });
  try {
    const definition = {
      title: "Echo",
      statement: "Cho số nguyên, in lại số đó.",
      deadline: "2026-12-10T00:00:00.000Z",
      tests: [{ input: "13\n", expectedOutput: "13\n" }],
      constraints: [],
      outputComparison: "exact",
    };
    const draft = await app.inject({
      url: "/classes/draft-class/lab-drafts",
      method: "POST",
      headers: ta,
      payload: { definition },
    });
    expect(draft.statusCode).toBe(201);
    const { id, version } = draft.json<{ id: string; version: number }>();
    const draftUrl = `/lab-drafts/${id}`;
    expect(
      (await app.inject({ url: draftUrl, headers: student })).statusCode,
    ).toBe(404);
    const list = await app.inject({
      url: "/classes/draft-class/labs",
      headers: student,
    });
    expect(list.json()).toEqual({
      items: [],
      nextCursor: null,
      availableTopics: [],
      progress: {
        easy: { ac: 0, total: 0 },
        medium: { ac: 0, total: 0 },
        hard: { ac: 0, total: 0 },
        unclassified: { ac: 0, total: 0 },
      },
    });
    const preview = await app.inject({
      url: draftUrl + "/student-preview",
      headers: ta,
    });
    expect(preview.json()).toMatchObject({ title: "Echo" });
    expect(preview.json()).not.toHaveProperty("tests");

    const save = {
      url: draftUrl,
      method: "PATCH" as const,
      headers: ta,
      payload: {
        expectedVersion: version,
        definition: { ...definition, title: "Echo phiên bản hai" },
      },
    };
    expect((await app.inject(save)).statusCode).toBe(200);
    expect((await app.inject(save)).statusCode).toBe(409);
    const open = {
      url: draftUrl + "/open",
      method: "POST" as const,
      headers: ta,
      payload: { expectedVersion: version + 1 },
    };
    const first = await app.inject(open);
    const second = await app.inject(open);
    expect(first.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    const openList = await app.inject({
      url: "/classes/draft-class/labs?status=open",
      headers: student,
    });
    expect(openList.json()).toMatchObject({
      items: [{ title: "Echo phiên bản hai", status: "open" }],
      nextCursor: null,
    });
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
