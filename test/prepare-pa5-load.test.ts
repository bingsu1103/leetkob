import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readBanList } from "../backend/src/constraints/domain/ban-list.policy.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { buildApp } from "./helpers/app.js";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "pa5-"));
  const db = join(dir, "judge.sqlite");
  const out = join(dir, "students.json");
  function prepare(path = out) {
    return spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/prepare-pa5-load.mjs",
        "--db",
        db,
        "--out",
        path,
      ],
      { encoding: "utf8" },
    );
  }
  return {
    db,
    out,
    prepare,
    close: () => rmSync(dir, { recursive: true, force: true }),
  };
}

it("refuses existing files and repository destinations before creating any accounts", () => {
  const { db, out, prepare, close } = fixture();
  try {
    writeFileSync(out, "existing");
    expect(prepare().status).toBe(1);
    expect(readFileSync(out, "utf8")).toBe("existing");
    writeFileSync(join(out, "..", ".git"), "");
    expect(prepare(join(out, "..", "fresh.json")).status).toBe(1);
    expect(existsSync(db)).toBe(false);
  } finally {
    close();
  }
});

it("provisions 80 distinct student sessions with access to the same open echo lab", async () => {
  const { db, out, prepare, close } = fixture();
  try {
    const result = prepare();
    expect(result.status).toBe(0);
    expect(result.stdout.length).toBe(0);
    expect(statSync(out).mode & 0o777).toBe(0o600);
    const { labId, students } = JSON.parse(readFileSync(out, "utf8")) as {
      labId: string;
      students: { username: string; password: string }[];
    };
    expect(students.length).toBe(80);
    expect(new Set(students.map((s) => s.password)).size).toBe(80);
    const store = new SqliteLabRepository(db);
    let time = Date.now();
    const app = buildApp({
      store,
      identityDatabasePath: db,
      classDatabasePath: db,
      now: () => new Date(time),
    });
    try {
      const lab = store.findLab(labId);
      expect(lab?.deadline.getTime()).toBeGreaterThan(time + 90 * 86400000);
      expect(lab?.publishedAt).toBeNull();
      expect(lab?.tests?.length).toBeGreaterThan(0);
      for (const test of lab?.tests ?? [])
        expect(test.expectedOutput.trim()).toBe(test.input.trim());
      expect(
        lab?.constraints?.map((c) => Boolean(readBanList(c.text))).sort(),
      ).toEqual([false, true]);
      const ids = new Set<string>();
      for (const [index, payload] of students.entries()) {
        if (index % 20 === 0) time += 60000;
        const login = await app.inject({
          url: "/auth/sessions",
          method: "POST",
          payload,
        });
        expect(login.statusCode).toBe(201);
        const profile = login.json<{ id: string; role: string }>();
        expect(profile.role).toBe("student");
        ids.add(profile.id);
        const reply = await app.inject({
          url: "/labs/" + labId,
          headers: { cookie: login.headers["set-cookie"]?.split(";")[0] },
        });
        expect(reply.statusCode).toBe(200);
      }
      expect(ids.size).toBe(80);
    } finally {
      await app.close();
      store.close();
    }
  } finally {
    close();
  }
}, 120000);
