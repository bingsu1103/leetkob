import type {
  CheckConstraints,
  ConstraintDecision,
} from "../../constraints/application/constraint-checker.port.js";
import type { Constraint } from "../../constraints/domain/constraint.model.js";

export interface ClaimedRubricRecheck {
  token: string;
  labId: string;
  submissionId: string;
  studentId: string;
  version: number;
  source: string;
  statement: string;
  constraints: readonly Constraint[];
}

export interface RubricRecheckQueue {
  claim(now: number, leaseMs: number): ClaimedRubricRecheck | undefined;
  renew(claim: ClaimedRubricRecheck, now: number, leaseMs: number): boolean;
  complete(
    claim: ClaimedRubricRecheck,
    decisions: readonly ConstraintDecision[],
    now: number,
  ): boolean;
}

const LEASE_MS = 60_000;

export async function recheckNextConstraints(
  queue: RubricRecheckQueue,
  check: CheckConstraints,
  now: () => number = Date.now,
): Promise<boolean> {
  const claim = queue.claim(now(), LEASE_MS);
  if (claim === undefined) return false;

  let leaseLost = false;
  const renewal = setInterval(() => {
    try {
      leaseLost = !queue.renew(claim, now(), LEASE_MS);
    } catch {
      leaseLost = true;
    }
    if (leaseLost) clearInterval(renewal);
  }, LEASE_MS / 3);
  try {
    const decisions = await check(claim.source, claim.constraints, {
      labId: claim.labId,
      submissionId: claim.submissionId,
      statement: claim.statement,
      identities: [claim.studentId],
    });
    if (!leaseLost) queue.complete(claim, decisions, now());
    return true;
  } finally {
    clearInterval(renewal);
  }
}
