import console from "node:console";
import { createHash } from "node:crypto";
import { constants, createReadStream, lstatSync } from "node:fs";
import {
  chmod,
  copyFile,
  lstat,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

const usage =
  "Usage: npm run ops:verify-restore -- --backup-dir <backup directory> [--out <new report.json>]";

class RestoreError extends Error {}

function readOptions() {
  try {
    const { values } = parseArgs({
      options: { "backup-dir": { type: "string" }, out: { type: "string" } },
    });
    if (values["backup-dir"] && values.out !== "") return values;
  } catch {
    throw new RestoreError(usage);
  }
  throw new RestoreError(usage);
}

async function readManifest(directory) {
  try {
    const path = join(directory, "manifest.json");
    if (!(await lstat(path)).isFile()) throw new Error();
    const manifest = JSON.parse(await readFile(path, "utf8"));
    if (
      typeof manifest?.createdAt === "string" &&
      new Date(manifest.createdAt).toISOString() === manifest.createdAt &&
      Number.isInteger(manifest.schemaVersion) &&
      manifest.schemaVersion >= 0 &&
      manifest.schemaVersion <= 2147483647 &&
      typeof manifest.digest === "string" &&
      /^[0-9a-f]{64}$/.test(manifest.digest)
    ) {
      return manifest;
    }
  } catch {
    throw new RestoreError("The backup manifest is invalid.");
  }
  throw new RestoreError("The backup manifest is invalid.");
}

async function verifyDigest(path, digest) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest("hex") !== digest) {
    throw new RestoreError(
      "The backup digest mismatch prevented restore verification.",
    );
  }
}

function sampleChecks(database) {
  const tables = new Set(
    database
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .all()
      .map(({ name }) => name),
  );
  const count = (table) =>
    database.prepare(`SELECT count(*) AS count FROM ${table}`).get().count;
  const classTable = ["classroom_classes", "classes"].find((table) =>
    tables.has(table),
  );
  if (
    !tables.has("labs") ||
    !tables.has("submissions") ||
    (!classTable && !tables.has("lab_class_members"))
  ) {
    throw new RestoreError("The backup is missing required judge tables.");
  }
  const classes = classTable
    ? count(classTable)
    : database
        .prepare(
          `
        SELECT count(*) AS count FROM (
          SELECT class_id FROM labs WHERE class_id IS NOT NULL
          UNION SELECT class_id FROM lab_class_members
        )
      `,
        )
        .get().count;
  return {
    classes,
    submissions: count("submissions"),
    gradeRevisions: tables.has("grade_revisions")
      ? count("grade_revisions")
      : null,
    appeals: tables.has("appeals") ? count("appeals") : null,
  };
}

function inspectSnapshot(path, manifest) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    assertIntegrity(database);
    const migrationVersion = database
      .prepare("PRAGMA user_version")
      .get().user_version;
    if (migrationVersion !== manifest.schemaVersion) {
      throw new RestoreError(
        "The restored backup migration version mismatch prevented verification.",
      );
    }
    return {
      integrity: "ok",
      migrationVersion,
      sampleChecks: sampleChecks(database),
    };
  } finally {
    database.close();
  }
}

function assertIntegrity(database) {
  try {
    const result = database.prepare("PRAGMA integrity_check").all();
    if (result.length === 1 && result[0].integrity_check === "ok") return;
  } catch {
    throw new RestoreError(
      "The restored backup failed SQLite integrity_check.",
    );
  }
  throw new RestoreError("The restored backup failed SQLite integrity_check.");
}

async function verifyRestore(directory, manifest) {
  const snapshot = join(directory, "judge.sqlite");
  if (!(await lstat(snapshot)).isFile()) {
    throw new RestoreError("The backup snapshot must be a regular file.");
  }
  await verifyDigest(snapshot, manifest.digest);

  const temporary = await mkdtemp(join(tmpdir(), "leetkob-verify-restore-"));
  try {
    const restored = join(temporary, "restored.sqlite");
    await copyFile(snapshot, restored, constants.COPYFILE_EXCL);
    await chmod(restored, 0o600);
    // Verify the exact bytes SQLite will inspect in case the artifact changed during copying.
    await verifyDigest(restored, manifest.digest);
    return inspectSnapshot(restored, manifest);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function main() {
  const { "backup-dir": directory, out } = readOptions();
  if (out && lstatSync(out, { throwIfNoEntry: false })) {
    throw new RestoreError("The report output already exists.");
  }
  const manifest = await readManifest(directory);
  const checked = await verifyRestore(directory, manifest);
  const report = JSON.stringify({
    backupAt: manifest.createdAt,
    restoreCheckedAt: new Date().toISOString(),
    ...checked,
  });
  if (out) {
    try {
      await writeFile(out, `${report}\n`, {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
    } catch (error) {
      if (error.code === "EEXIST")
        throw new RestoreError("The report output already exists.");
      throw error;
    }
  }
  console.log(report);
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof RestoreError
      ? error.message
      : "SQLite restore verification failed.",
  );
  process.exitCode = 1;
}
