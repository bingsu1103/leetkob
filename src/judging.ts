import type {
  JudgeCase,
  JudgeResult,
  SubmissionQueue,
} from "./submission-queue.js";

const LEASE_MS = 60_000;

export type JudgeSubmission = (
  source: string,
  tests: readonly JudgeCase[],
) => Promise<JudgeResult>;

export async function judgeNext(
  queue: SubmissionQueue,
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
