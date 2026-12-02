import { execFile } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import { createReadStream, lstatSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import * as sqlite from "node:sqlite";
import { parseArgs, promisify } from "node:util";

const usage =
  "Usage: npm run ops:backup -- --source <judge.sqlite> --out-dir <new backup directory>";

class BackupError extends Error {}

function readOptions() {
  try {
    const { values } = parseArgs({
      options: { source: { type: "string" }, "out-dir": { type: "string" } },
    });
    if (values.source && values["out-dir"]) return values;
  } catch {
    throw new BackupError(usage);
  }
  throw new BackupError(usage);
}

async function createSnapshot(source, destination) {
  if (typeof sqlite.backup === "function") {
    const database = new sqlite.DatabaseSync(source, { readOnly: true });
    try {
      database.exec("PRAGMA busy_timeout = 5000");
      await sqlite.backup(database, destination);
    } finally {
      database.close();
    }
  } else {
    try {
      await promisify(execFile)(
        "sqlite3",
        [
          "-batch",
          "-readonly",
          "-init",
          "/dev/null",
          resolve(source),
          ".timeout 5000",
          ".backup judge.sqlite",
        ],
        { cwd: dirname(destination) },
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      throw new BackupError(
        "Install the SQLite CLI or use Node.js 22.16+ for SQLite backup.",
      );
    }
  }

  const snapshot = new sqlite.DatabaseSync(destination);
  try {
    // Store a standalone artifact even when the live database uses WAL.
    snapshot.exec("PRAGMA journal_mode = DELETE");
    return snapshot.prepare("PRAGMA user_version").get().user_version;
  } finally {
    snapshot.close();
  }
}

async function main() {
  const { source, "out-dir": directory } = readOptions();
  const sourceStat = lstatSync(source, { throwIfNoEntry: false });
  if (!sourceStat?.isFile()) {
    throw new BackupError("The source must be an existing SQLite file.");
  }

  process.umask(0o077);
  try {
    await mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new BackupError("The backup directory already exists.");
    }
    throw error;
  }
  try {
    const destination = join(directory, "judge.sqlite");
    const createdAt = new Date().toISOString();
    const schemaVersion = await createSnapshot(source, destination);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(destination)) hash.update(chunk);
    const manifest = JSON.stringify({
      createdAt,
      schemaVersion,
      digest: hash.digest("hex"),
    });
    await writeFile(join(directory, "manifest.json"), `${manifest}\n`, {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    console.log(manifest);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof BackupError ? error.message : "SQLite backup failed.",
  );
  process.exitCode = 1;
}
