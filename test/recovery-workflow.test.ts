import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateClasses } from "../backend/src/bootstrap/sqlite-migrations.js";

let workspace: string;
let source: string;
let backupDir: string;
let reportPath: string;
let database: DatabaseSync;
const isoTimestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "leetkob-recovery-test-"));
  source = join(workspace, "active.sqlite");
  backupDir = join(workspace, "backup");
  reportPath = join(workspace, "report.json");
  database = new DatabaseSync(source);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA wal_autocheckpoint = 0;
    PRAGMA user_version = 7;
    CREATE TABLE classes (id TEXT PRIMARY KEY);
    CREATE TABLE labs (id TEXT PRIMARY KEY, class_id TEXT REFERENCES classes(id));
    CREATE TABLE submissions (id TEXT PRIMARY KEY, lab_id TEXT REFERENCES labs(id), source TEXT);
    CREATE TABLE grade_revisions (id TEXT PRIMARY KEY, submission_id TEXT REFERENCES submissions(id));
    CREATE TABLE appeals (id TEXT PRIMARY KEY, grade_revision_id TEXT REFERENCES grade_revisions(id));
    BEGIN;
    INSERT INTO classes VALUES ('synthetic-class');
    INSERT INTO labs VALUES ('synthetic-lab', 'synthetic-class');
    INSERT INTO submissions (rowid, id, lab_id, source) VALUES
      (50, 'synthetic-submission', 'synthetic-lab', 'synthetic-code');
    INSERT INTO grade_revisions VALUES ('synthetic-grade', 'synthetic-submission');
    INSERT INTO appeals VALUES ('synthetic-appeal', 'synthetic-grade');
    COMMIT;
  `);
});

afterEach(() => {
  database.close();
  rmSync(workspace, { recursive: true, force: true });
});

function runScript(script: string, ...args: string[]) {
  return spawnSync(
    process.execPath,
    ["--no-warnings", `scripts/${script}.mjs`, ...args],
    {
      encoding: "utf8",
      timeout: 10_000,
    },
  );
}

function backup() {
  const result = runScript(
    "backup-judge-db",
    "--source",
    source,
    "--out-dir",
    backupDir,
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

function verify(...args: string[]) {
  return runScript("verify-judge-restore", "--backup-dir", backupDir, ...args);
}

describe("SQLite recovery workflow", () => {
  it("creates a private consistent snapshot from a running WAL database", () => {
    expect(statSync(`${source}-wal`).size).toBeGreaterThan(0);
    database.exec("BEGIN; INSERT INTO classes VALUES ('uncommitted-class');");
    const manifestPath = join(backupDir, "manifest.json");
    const snapshotPath = join(backupDir, "judge.sqlite");
    const manifest = backup();

    expect(readdirSync(backupDir).sort()).toEqual([
      "judge.sqlite",
      "manifest.json",
    ]);
    expect(statSync(backupDir).mode & 0o777).toBe(0o700);
    expect(statSync(snapshotPath).mode & 0o777).toBe(0o600);
    expect(statSync(manifestPath).mode & 0o777).toBe(0o600);
    expect(readFileSync(manifestPath, "utf8")).toBe(manifest);
    const parsedManifest = JSON.parse(manifest) as { createdAt: string };
    expect(parsedManifest.createdAt).toMatch(isoTimestamp);
    expect(parsedManifest).toEqual({
      createdAt: parsedManifest.createdAt,
      schemaVersion: 7,
      digest: createHash("sha256")
        .update(readFileSync(snapshotPath))
        .digest("hex"),
    });

    const snapshot = new DatabaseSync(snapshotPath, { readOnly: true });
    try {
      expect(snapshot.prepare("SELECT id FROM classes").all()).toEqual([
        { id: "synthetic-class" },
      ]);
      expect(
        snapshot.prepare("SELECT rowid, source FROM submissions").all(),
      ).toEqual([{ rowid: 50, source: "synthetic-code" }]);
    } finally {
      snapshot.close();
    }
  });

  it("verifies a restored copy and emits only recovery metadata", () => {
    const manifest = JSON.parse(backup()) as { createdAt: string };
    database.exec("INSERT INTO classes VALUES ('later-class');");

    const result = verify("--out", reportPath);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(readFileSync(reportPath, "utf8"));
    expect(statSync(reportPath).mode & 0o777).toBe(0o600);
    const report = JSON.parse(result.stdout) as { restoreCheckedAt: string };
    expect(report.restoreCheckedAt).toMatch(isoTimestamp);
    expect(report).toEqual({
      backupAt: manifest.createdAt,
      restoreCheckedAt: report.restoreCheckedAt,
      integrity: "ok",
      migrationVersion: 7,
      sampleChecks: {
        classes: 1,
        submissions: 1,
        gradeRevisions: 1,
        appeals: 1,
      },
    });
    expect(
      database.prepare("SELECT count(*) AS total FROM classes").get(),
    ).toEqual({ total: 2 });
  });

  it("counts an empty classroom in the restored product database", () => {
    database.exec(`
      ALTER TABLE classes RENAME TO lab_class_members;
      ALTER TABLE lab_class_members ADD COLUMN class_id TEXT;
      ALTER TABLE lab_class_members ADD COLUMN user_id TEXT;
      ALTER TABLE lab_class_members ADD COLUMN role TEXT;
      UPDATE lab_class_members SET class_id = id;
    `);
    migrateClasses(database);
    database.exec(
      "INSERT INTO classroom_classes VALUES ('empty-class', 'legacy-term', 'Empty class', 'active')",
    );
    backup();
    const result = verify();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      sampleChecks: { classes: 2 },
    });
  });

  it("reports unavailable appeal and grade checks for a legacy database", () => {
    database.exec(`
      DROP TABLE appeals;
      DROP TABLE grade_revisions;
      ALTER TABLE classes RENAME TO lab_class_members;
      ALTER TABLE lab_class_members RENAME COLUMN id TO class_id;
      PRAGMA user_version = 0;
    `);
    backup();

    const result = verify();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      migrationVersion: 0,
      sampleChecks: {
        classes: 1,
        submissions: 1,
        gradeRevisions: null,
        appeals: null,
      },
    });
  });

  it("rejects a modified snapshot before attempting to open it as SQLite", () => {
    backup();
    writeFileSync(
      join(backupDir, "judge.sqlite"),
      "synthetic corrupt SQLite file",
    );

    const result = verify("--out", reportPath);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/digest mismatch/i);
    expect(result.stdout).toBe("");
    expect(existsSync(reportPath)).toBe(false);
  });

  it("rejects a snapshot that matches its digest but fails SQLite integrity checks", () => {
    const manifest = JSON.parse(backup()) as { digest: string };
    const brokenSnapshot = "synthetic corrupt SQLite file";
    writeFileSync(join(backupDir, "judge.sqlite"), brokenSnapshot);
    writeFileSync(
      join(backupDir, "manifest.json"),
      JSON.stringify({
        ...manifest,
        digest: createHash("sha256").update(brokenSnapshot).digest("hex"),
      }),
    );

    const result = verify();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/failed sqlite integrity_check/i);
    expect(result.stdout).toBe("");
  });

  it("rejects a manifest without valid recovery metadata", () => {
    backup();
    writeFileSync(
      join(backupDir, "manifest.json"),
      '{"privateValue":"synthetic-code"}',
    );

    const result = verify();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/manifest is invalid/i);
    expect(result.stderr).not.toContain("synthetic-code");
    expect(result.stdout).toBe("");
  });

  it("rejects a backup with a schema version different from the manifest", () => {
    const manifest = JSON.parse(backup()) as { schemaVersion: number };
    writeFileSync(
      join(backupDir, "manifest.json"),
      JSON.stringify({ ...manifest, schemaVersion: 6 }),
    );

    const result = verify();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/migration version mismatch/i);
    expect(result.stdout).toBe("");
  });

  it("rejects attempts to direct verification at an active database", () => {
    backup();
    const original = readFileSync(source);
    const restoreIntoActive = verify("--target", source);
    expect(restoreIntoActive.status).toBe(1);
    expect(restoreIntoActive.stderr).toMatch(/usage/i);
    expect(restoreIntoActive.stdout).toBe("");

    const overwriteActive = verify("--out", source);
    expect(overwriteActive.status).toBe(1);
    expect(overwriteActive.stderr).toMatch(/report output already exists/i);
    expect(overwriteActive.stdout).toBe("");
    expect(readFileSync(source)).toEqual(original);
    expect(database.prepare("SELECT id FROM submissions").get()).toEqual({
      id: "synthetic-submission",
    });
  });

  it("leaves an existing backup untouched on retry", () => {
    const manifest = backup();
    const original = readFileSync(join(backupDir, "judge.sqlite"));
    database.exec("INSERT INTO classes VALUES ('later-class');");

    const result = runScript(
      "backup-judge-db",
      "--source",
      source,
      "--out-dir",
      backupDir,
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/backup directory already exists/i);
    expect(readFileSync(join(backupDir, "manifest.json"), "utf8")).toBe(
      manifest,
    );
    expect(readFileSync(join(backupDir, "judge.sqlite"))).toEqual(original);
  });
});
