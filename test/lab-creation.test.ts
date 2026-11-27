import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { buildApp } from "./helpers/app.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";

const now = new Date("2026-11-27T10:00:00Z");
const ta = { authorization: "Bearer ta:ta-a" };
const lab = {
  title: "sort-merge",
  deadline: "2026-11-27T11:00:00.000Z",
  statement: "Read and sort the input.",
  tests: [
    { input: "2 1", expectedOutput: "1 2" },
    { input: "0 ".repeat(26_000), expectedOutput: "" },
  ],
  constraints: [
    { id: "no-sort", text: "Do not call `std::sort`.", deduction: 2 },
    { id: "merge-sort", text: "Implement merge sort.", deduction: 3 },
  ],
};

it("creates a lab only in an assigned class and persists its private judge definition", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-labs-"));
  const path = join(directory, "lab.sqlite");
  const store = new SqliteLabRepository(path);
  store.assignTaToClass("ta-a", "class-a");
  store.enrollStudent("student-a", "class-a");
  const app = buildApp({ store, now: () => now });

  try {
    const submit = (
      classId: string,
      headers: Record<string, string>,
      payload: unknown,
    ) =>
      app.inject({
        method: "POST",
        url: `/classes/${classId}/labs`,
        headers,
        payload,
      });

    expect((await submit("class-a", {}, lab)).statusCode).toBe(401);
    expect(
      (
        await submit(
          "class-a",
          { authorization: "Bearer student:student-a" },
          lab,
        )
      ).statusCode,
    ).toBe(403);
    expect((await submit("class-b", ta, {})).statusCode).toBe(404);
    expect(
      (await submit("class-a", ta, { ...lab, deadline: now.toISOString() }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await submit("class-a", ta, {
          ...lab,
          constraints: [lab.constraints[0], lab.constraints[0]],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await submit("class-a", ta, { ...lab, publishedBy: "ta-a" })).statusCode,
    ).toBe(400);

    const created = await submit("class-a", ta, lab);
    expect(created.statusCode).toBe(201);
    const { id, ...payload } = created.json<{
      id: string;
      title: string;
      deadline: string;
    }>();
    expect(created.headers.location).toBe(`/labs/${id}`);
    expect(payload).toEqual({ title: lab.title, deadline: lab.deadline });

    const visible = await app.inject({ url: `/labs/${id}`, headers: ta });
    expect(visible.statusCode).toBe(200);
    expect(visible.json()).toEqual({
      id,
      title: lab.title,
      deadline: lab.deadline,
      statement: lab.statement,
      constraints: lab.constraints,
      publishedAt: null,
    });
    const hidden = await app.inject({
      url: `/labs/${id}`,
      headers: { authorization: "Bearer ta:ta-b" },
    });
    expect(hidden.statusCode).toBe(404);

    const reopened = new SqliteLabRepository(path);
    try {
      expect(reopened.isStudentEnrolled("student-a", "class-a")).toBe(true);
      expect(reopened.findLab(id)).toEqual({
        ...lab,
        id,
        classId: "class-a",
        deadline: new Date(lab.deadline),
        pendingReviewCount: 0,
        publishedAt: null,
        publishedBy: null,
      });
      expect(
        reopened.publish(id, "ta-a", new Date(lab.deadline)),
      ).toMatchObject({ status: "published" });
    } finally {
      reopened.close();
    }
    expect(store.publish(id, "ta-b", new Date("2026-11-28T10:00:00Z"))).toEqual(
      {
        status: "published",
        publication: {
          publishedAt: new Date(lab.deadline),
          publishedBy: "ta-a",
        },
      },
    );
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("accepts a valid lab definition larger than the submission body limit", async () => {
  const store = new SqliteLabRepository(":memory:");
  store.assignTaToClass("ta-a", "class-a");
  const app = buildApp({ store, now: () => now });
  const judgeCase = {
    input: "0 ".repeat(16_384),
    expectedOutput: "0 ".repeat(16_384),
  };

  try {
    const response = await app.inject({
      method: "POST",
      url: "/classes/class-a/labs",
      headers: ta,
      payload: { ...lab, tests: Array.from({ length: 7 }, () => judgeCase) },
    });
    expect(response.statusCode).toBe(201);
    expect(
      store.findLab(response.json<{ id: string }>().id)?.tests,
    ).toHaveLength(7);
  } finally {
    await app.close();
    store.close();
  }
});
