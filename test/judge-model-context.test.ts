import { expect, it, vi } from "vitest";

import { judgeNextSubmission } from "../backend/src/judging/application/judge-next-submission.use-case.js";
import type { JudgeQueue } from "../backend/src/judging/application/judge-queue.port.js";
import type { CheckConstraints } from "../backend/src/constraints/application/constraint-checker.port.js";

it("sends the frozen lab statement and known identity to the constraint boundary", async () => {
  const claim = {
    id: "synthetic-submission",
    token: "synthetic-lease",
    labId: "local-lab",
    studentId: "student-local",
    source: "int main(){}",
    statement: "Solve the original exercise.",
    tests: [{ input: "", expectedOutput: "" }],
    constraints: [{ id: "algorithm", text: "Use merge sort.", deduction: 2 }],
  };
  const complete = vi.fn(() => true);
  const queue: JudgeQueue = {
    claim: () => claim,
    renew: vi.fn(),
    complete,
  };
  const checker = vi.fn<CheckConstraints>().mockResolvedValue([]);

  await expect(
    judgeNextSubmission(
      queue,
      () => Promise.resolve({ verdict: "AC", tests: [{ verdict: "AC" }] }),
      checker,
    ),
  ).resolves.toBe(true);
  expect(checker).toHaveBeenCalledWith(claim.source, claim.constraints, {
    labId: claim.labId,
    statement: claim.statement,
    submissionId: claim.id,
    identities: [claim.studentId],
  });
  expect(complete).toHaveBeenCalledOnce();
});

it("lets the worker retry a job after an unsuccessful lease renewal", async () => {
  vi.useFakeTimers();
  try {
    const renew = vi.fn(() => {
      throw new Error("database is busy");
    });
    const complete = vi.fn(() => true);
    const queue: JudgeQueue = {
      claim: () => ({
        id: "synthetic-submission",
        token: "synthetic-lease",
        source: "int main(){}",
        tests: [],
        constraints: [],
      }),
      renew,
      complete,
    };
    const judge = async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 21_000));
      return { verdict: "AC", tests: [] } as const;
    };
    const attempt = judgeNextSubmission(queue, judge);
    const rejected = expect(attempt).rejects.toThrow(
      "Could not renew the judge lease",
    );

    await vi.advanceTimersByTimeAsync(21_000);
    await rejected;
    expect(renew).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
