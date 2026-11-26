import type { CheckConstraints } from "../../constraints/application/constraint-checker.port.js";
import type { JudgeQueue } from "./judge-queue.port.js";
import type { JudgeSubmission } from "./submission-judge.port.js";

const LEASE_MS = 60_000;

export async function judgeNextSubmission(
  queue: JudgeQueue,
  judge: JudgeSubmission,
  check?: CheckConstraints,
): Promise<boolean> {
  const claim = queue.claim(Date.now(), LEASE_MS);
  if (claim === undefined) return false;

  const renewal = setInterval(() => {
    queue.renew(claim, Date.now() + LEASE_MS);
  }, LEASE_MS / 3);
  try {
    const result = await judge(claim.source, claim.tests);
    const decisions =
      check && result.verdict === "AC" && claim.constraints.length > 0
        ? await check(claim.source, claim.constraints)
        : [];
    queue.complete(claim, result, decisions);
    return true;
  } finally {
    clearInterval(renewal);
  }
}
