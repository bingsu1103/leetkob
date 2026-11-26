import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  CheckConstraints,
  ConstraintDecision,
} from "../backend/src/application/constraints/constraint-checker.port.js";
import { judgeNextSubmission } from "../backend/src/application/judging/judge-next-submission.use-case.js";
import type { Constraint } from "../backend/src/domain/constraints/constraint.model.js";
import type { JudgeResult } from "../backend/src/domain/submissions/submission.model.js";
import { InMemoryLabRepository } from "../backend/src/infrastructure/persistence/in-memory-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/infrastructure/persistence/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const source = "int main() { std::sort(a, b); }";
const constraints = [
  { id: "C1", text: "Do not call `std::sort`.", deduction: 2 },
] as const;
const decisions = [
  {
    constraint: "C1",
    method: "hard-rule",
    verdict: "violation",
    evidence: [{ line: 1, text: source }],
  },
] as const satisfies readonly ConstraintDecision[];
const accepted = { verdict: "AC", tests: [{ verdict: "AC" }] } as const;
const tests = [{ input: "private input", expectedOutput: "private output" }];
const directories: string[] = [];
const queues: SqliteSubmissionQueue[] = [];
const apps: ReturnType<typeof buildApp>[] = [];

function createDatabasePath(): string {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-constraint-queue-"));
  directories.push(directory);
  return join(directory, "judge.sqlite");
}

function openQueue(filename: string): SqliteSubmissionQueue {
  const queue = new SqliteSubmissionQueue(filename);
  queues.push(queue);
  return queue;
}

function readStoredResult(filename: string, id: string) {
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    return db
      .prepare(
        "SELECT constraints, constraint_decisions, result FROM submissions WHERE id = ?",
      )
      .get(id);
  } finally {
    db.close();
  }
}

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const queue of queues.splice(0)) queue.close();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("constraint decisions in the judging queue", () => {
  it("migrates an existing database without changing previously judged submissions", async () => {
    const filename = createDatabasePath();
    const legacy = new DatabaseSync(filename);
    try {
      legacy.exec(`
        CREATE TABLE submissions (
          id TEXT PRIMARY KEY NOT NULL,
          lab_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          request_key TEXT NOT NULL,
          source TEXT NOT NULL,
          tests TEXT NOT NULL,
          claim_token TEXT,
          lease_until INTEGER,
          result TEXT,
          UNIQUE (lab_id, student_id, request_key)
        ) STRICT;
      `);
      const insert = legacy.prepare(`
        INSERT INTO submissions (id, lab_id, student_id, request_key, source, tests, result)
        VALUES (?, 'lab', 'student', ?, ?, ?, ?)
      `);
      insert.run(
        "old",
        "old",
        JSON.stringify(source),
        JSON.stringify(tests),
        JSON.stringify(accepted),
      );
      insert.run(
        "waiting",
        "waiting",
        JSON.stringify(source),
        JSON.stringify(tests),
        null,
      );
    } finally {
      legacy.close();
    }

    const first = new SqliteSubmissionQueue(filename);
    try {
      expect(first.read("old", "student")).toEqual({
        id: "old",
        labId: "lab",
        status: "judged",
        result: accepted,
      });
      expect(first.read("waiting", "student")).toEqual({
        id: "waiting",
        labId: "lab",
        status: "queued",
      });
    } finally {
      first.close();
    }

    const reopened = openQueue(filename);
    const check = vi.fn<CheckConstraints>().mockResolvedValue(decisions);
    await expect(
      judgeNextSubmission(reopened, () => Promise.resolve(accepted), check),
    ).resolves.toBe(true);
    expect(check).not.toHaveBeenCalled();
    for (const id of ["old", "waiting"]) {
      expect(readStoredResult(filename, id)).toEqual({
        constraints: "[]",
        constraint_decisions: "[]",
        result: JSON.stringify(accepted),
      });
    }
  });

  it("snapshots constraints at submission and exposes only judging verdicts to students", async () => {
    const filename = createDatabasePath();
    const queue = openQueue(filename);
    const mutableConstraints: Constraint[] = constraints.map((constraint) => ({
      ...constraint,
    }));
    const repository = new InMemoryLabRepository([
      {
        id: "lab",
        classId: "class",
        title: "Test lab",
        deadline: new Date("2099-01-01T00:00:00Z"),
        pendingReviewCount: 0,
        publishedAt: null,
        publishedBy: null,
        tests,
        constraints: mutableConstraints,
      },
    ]);
    repository.enrollStudent("student", "class");
    const app = buildApp({ store: repository, queue });
    apps.push(app);
    const headers = {
      authorization: "Bearer student:student",
      "idempotency-key": "original",
    };
    const submit = () =>
      app.inject({
        method: "POST",
        url: "/labs/lab/submissions",
        headers,
        payload: { source },
      });
    const receipt = await submit();
    expect(receipt.statusCode).toBe(202);
    const { id } = receipt.json<{ id: string }>();

    mutableConstraints.splice(0, 1, {
      id: "changed",
      text: "Use recursion.",
      deduction: 8,
    });
    expect((await submit()).json()).toEqual({ id, status: "queued" });

    const check = vi.fn<CheckConstraints>().mockResolvedValue(decisions);
    expect(
      await judgeNextSubmission(queue, () => Promise.resolve(accepted), check),
    ).toBe(true);
    expect(check).toHaveBeenCalledExactlyOnceWith(source, constraints);
    expect(readStoredResult(filename, id)).toEqual({
      constraints: JSON.stringify(constraints),
      constraint_decisions: JSON.stringify(decisions),
      result: JSON.stringify(accepted),
    });
    const status = await app.inject({ url: `/submissions/${id}`, headers });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ id, status: "judged", result: accepted });
  });

  it.each<JudgeResult>([
    { verdict: "WA", tests: [{ verdict: "WA" }] },
    { verdict: "CE", tests: [] },
  ])("skips constraint checking for a $verdict submission", async (result) => {
    const filename = createDatabasePath();
    const queue = openQueue(filename);
    const { id } = queue.enqueue(
      "lab",
      "student",
      "new",
      source,
      tests,
      constraints,
    );
    const check = vi.fn<CheckConstraints>().mockResolvedValue(decisions);

    expect(
      await judgeNextSubmission(queue, () => Promise.resolve(result), check),
    ).toBe(true);
    expect(check).not.toHaveBeenCalled();
    expect(readStoredResult(filename, id)).toEqual({
      constraints: JSON.stringify(constraints),
      constraint_decisions: "[]",
      result: JSON.stringify(result),
    });
  });

  it("rejects a stale worker's verdict and decisions together", () => {
    const filename = createDatabasePath();
    const first = openQueue(filename);
    const { id } = first.enqueue(
      "lab",
      "student",
      "new",
      source,
      tests,
      constraints,
    );
    const stale = first.claim(100, 100);
    const restarted = openQueue(filename);
    const current = restarted.claim(200, 100);
    expect(stale?.id).toBe(id);
    expect(current?.id).toBe(id);
    if (stale === undefined || current === undefined) {
      throw new Error("Expected both workers to claim the submission");
    }
    const staleDecisions = [
      { constraint: "C1", method: "hard-rule", verdict: "pass", evidence: [] },
    ] as const;

    expect(first.complete(stale, accepted, staleDecisions)).toBe(false);
    expect(readStoredResult(filename, id)).toMatchObject({
      result: null,
      constraint_decisions: "[]",
    });
    expect(restarted.complete(current, accepted, decisions)).toBe(true);
    expect(first.complete(stale, accepted, staleDecisions)).toBe(false);
    expect(readStoredResult(filename, id)).toMatchObject({
      result: JSON.stringify(accepted),
      constraint_decisions: JSON.stringify(decisions),
    });
  });
});
