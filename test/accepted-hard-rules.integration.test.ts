import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import { createConstraintChecker } from "../backend/src/application/constraints/check-constraints.use-case.js";
import { judgeNextSubmission } from "../backend/src/application/judging/judge-next-submission.use-case.js";
import { SqliteSubmissionQueue } from "../backend/src/infrastructure/persistence/sqlite-submission-queue.adapter.js";

it.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "stores a hard-rule violation for a real Accepted C++ submission",
  async () => {
    const { analyzeCppInDocker, judgeInDocker } = await import(
      "../backend/src/infrastructure/sandbox/docker-cpp-sandbox.adapter.js"
    );
    const dir = mkdtempSync(join(tmpdir(), "leetkob-hard-accepted-"));
    const filename = join(dir, "queue.sqlite");
    const queue = new SqliteSubmissionQueue(filename);
    const source = [
      "#include <algorithm>",
      "int main() { int a[]{2, 1};",
      "  std::sort(a, a + 2);",
      "  return a[0] != 1;",
      "}",
    ].join("\n");

    try {
      const { id } = queue.enqueue(
        "lab",
        "student",
        "submission",
        source,
        [{ input: "", expectedOutput: "" }],
        [{ id: "hard", text: "Do not call `std::sort`.", deduction: 2 }],
      );
      const check = createConstraintChecker({
        analyze: analyzeCppInDocker,
        modelOff: true,
      });
      expect(await judgeNextSubmission(queue, judgeInDocker, check)).toBe(true);

      expect(queue.read(id, "student")).toEqual({
        id,
        labId: "lab",
        status: "judged",
        result: { verdict: "AC", tests: [{ verdict: "AC" }] },
      });
      const db = new DatabaseSync(filename, { readOnly: true });
      try {
        const row = db
          .prepare("SELECT constraint_decisions FROM submissions WHERE id = ?")
          .get(id);
        expect(row).toEqual({
          constraint_decisions: JSON.stringify([
            {
              constraint: "hard",
              method: "hard-rule",
              verdict: "violation",
              evidence: [{ line: 3, text: "  std::sort(a, a + 2);" }],
            },
          ]),
        });
      } finally {
        db.close();
      }
    } finally {
      queue.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  30_000,
);
