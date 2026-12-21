export const JUDGING_SLO = {
  objective: 0.95,
  verdictWithinMs: 60_000,
  cohortStartMs: 16 * 60_000,
  cohortEndMs: 60_000,
} as const;

export interface SloCohort {
  accepted: number;
  met: number;
  missedTraceIds: string[];
}

export interface SloAlert {
  id: number;
  firedAt: string;
  resolvedAt: string | null;
  accepted: number;
  met: number;
  traceIds: string[];
}

export interface SloReport {
  slo: {
    objective: number;
    verdictWithinMs: number;
    from: string;
    to: string;
    accepted: number;
    met: number;
    ratio: number | null;
  };
  items: SloAlert[];
}

// No accepted submissions means there is nothing to judge the service on.
export function sloState({
  accepted,
  met,
}: SloCohort): "no-data" | "met" | "missed" {
  if (accepted === 0) return "no-data";
  return met / accepted >= JUDGING_SLO.objective ? "met" : "missed";
}
