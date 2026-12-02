import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judgeNextPreflight } from "../../backend/src/judging/application/judge-preflight.use-case.js";
import { SqlitePreflightQueue } from "../../backend/src/judging/infrastructure/sqlite-preflight.adapter.js";

const directory = mkdtempSync(join(tmpdir(), "leetkob-e2e-"));
const databasePath = join(directory, "judge.sqlite");
writeFileSync(
  join(directory, "recovery.json"),
  JSON.stringify({
    backupAt: "2026-12-01T01:00:00.000Z",
    restoreCheckedAt: "2026-12-01T01:05:00.000Z",
    integrity: "ok",
    migrationVersion: 1,
    sampleChecks: { classes: 2, submissions: 3, gradeRevisions: 4, appeals: 1 },
  }),
);
const server = spawn(
  process.execPath,
  ["dist/bootstrap/http-api.bootstrap.js"],
  {
    env: {
      PATH: process.env.PATH,
      PORT: process.env.LEETKOB_E2E_PORT ?? "43971",
      JUDGE_DB_PATH: databasePath,
      JUDGE_DEMO: "1",
      MODEL_OFF: "1",
      OPS_REPORT_DIR: directory,
    },
    stdio: "inherit",
  },
);
const preflight = new SqlitePreflightQueue(databasePath);
const preflightTimer = setInterval(() => {
  void judgeNextPreflight(preflight, (_source, cases) =>
    Promise.resolve({
      verdict: "AC",
      tests: cases.map(() => ({ verdict: "AC" })),
    }),
  ).catch(() => {
    server.kill("SIGTERM");
  });
}, 250);

function stop() {
  server.kill("SIGTERM");
}

process.once("SIGTERM", stop);
process.once("SIGINT", stop);

try {
  process.exitCode = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.once("close", (code, signal) => {
      resolve(code ?? (signal === "SIGTERM" ? 0 : 1));
    });
  });
} finally {
  clearInterval(preflightTimer);
  preflight.close();
  rmSync(directory, { recursive: true, force: true });
}
