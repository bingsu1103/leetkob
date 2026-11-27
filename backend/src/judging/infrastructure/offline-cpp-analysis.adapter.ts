import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { CppFact } from "../../constraints/domain/ban-list.policy.js";
import { parseCppFacts } from "./cpp-facts.parser.js";

// The offline checker image launches this syntax-only operation in its private tmpfs.
export function analyzeCppInOfflineImage(
  source: string,
): Promise<readonly CppFact[] | undefined> {
  const directory = mkdtempSync(join("/work", "analysis-"));
  try {
    const result = spawnSync(
      "/usr/bin/timeout",
      ["--signal=KILL", "10s", "/opt/leetkob/entrypoint.sh", "analyze"],
      {
        cwd: directory,
        env: {
          PATH: "/usr/local/bin:/usr/bin:/bin",
          LC_ALL: "C",
          TMPDIR: directory,
        },
        input: source,
        encoding: "utf8",
        timeout: 11_000,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    if (
      result.error &&
      "code" in result.error &&
      result.error.code === "ENOENT"
    ) {
      throw result.error;
    }
    return Promise.resolve(
      result.error || result.status !== 0
        ? undefined
        : parseCppFacts(result.stdout),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
