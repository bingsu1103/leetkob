import type { JudgeQueue, JudgeSubmission } from "./ports.js";

const LEASE_MS = 60_000;

export async function judgeNext(
  queue: JudgeQueue,
  judge: JudgeSubmission,
): Promise<boolean> {
  const claim = queue.claim(Date.now(), LEASE_MS);
  if (claim === undefined) return false;

  const renewal = setInterval(() => {
    queue.renew(claim, Date.now() + LEASE_MS);
  }, LEASE_MS / 3);
  try {
    const result = await judge(claim.source, claim.tests);
    queue.complete(claim, result);
    return true;
  } finally {
    clearInterval(renewal);
  }
}
