import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "leetkob-e2e-"));
const server = spawn(
  process.execPath,
  ["dist/bootstrap/http-api.bootstrap.js"],
  {
    env: {
      PATH: process.env.PATH,
      PORT: process.env.LEETKOB_E2E_PORT ?? "43971",
      JUDGE_DB_PATH: join(directory, "judge.sqlite"),
      JUDGE_DEMO: "1",
      MODEL_OFF: "1",
    },
    stdio: "inherit",
  },
);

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
  rmSync(directory, { recursive: true, force: true });
}
