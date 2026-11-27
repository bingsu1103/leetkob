import type { CheckConstraints } from "../../constraints/application/constraint-checker.port.js";
import type { ClaimedSubmission, JudgeQueue } from "./judge-queue.port.js";
import type { JudgeSubmission } from "./submission-judge.port.js";

const LEASE_MS = 60_000;

function checkClaim(check: CheckConstraints, claim: ClaimedSubmission) {
  if (!claim.labId || !claim.statement) {
    return check(claim.source, claim.constraints);
  }
  return check(claim.source, claim.constraints, {
    labId: claim.labId,
    statement: claim.statement,
    submissionId: claim.id,
    ...(claim.studentId ? { identities: [claim.studentId] } : {}),
  });
}

export async function judgeNextSubmission(
  queue: JudgeQueue,
  judge: JudgeSubmission,
  check?: CheckConstraints,
): Promise<boolean> {
  const claim = queue.claim(Date.now(), LEASE_MS);
  if (claim === undefined) return false;

  let renewalError: Error | undefined;
  const renewal = setInterval(() => {
    try {
      queue.renew(claim, Date.now() + LEASE_MS);
    } catch (cause) {
      renewalError = new Error("Could not renew the judge lease", { cause });
      clearInterval(renewal);
    }
  }, LEASE_MS / 3);
  const requireLease = () => {
    if (renewalError) throw renewalError;
  };
  try {
    const result = await judge(claim.source, claim.tests);
    requireLease();
    const decisions =
      check && result.verdict === "AC" && claim.constraints.length > 0
        ? await checkClaim(check, claim)
        : [];
    requireLease();
    queue.complete(claim, result, decisions);
    return true;
  } finally {
    clearInterval(renewal);
  }
}
