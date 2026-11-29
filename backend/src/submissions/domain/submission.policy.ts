export function isValidSource(source: string | undefined): source is string {
  return (
    source !== undefined &&
    source.trim() !== "" &&
    new TextEncoder().encode(source).length <= 64 * 1024
  );
}

// Waiting limits bound the queue. The attempt limit also bounds how much a
// student can learn about private tests from repeated verdicts.
export const SUBMISSION_LIMITS = {
  attemptsPerLab: 50,
  waitingPerLab: 5,
  waitingPerStudent: 50,
  waitingTotal: 1000,
} as const;

export type SubmissionLimits = Readonly<
  Record<keyof typeof SUBMISSION_LIMITS, number>
>;
