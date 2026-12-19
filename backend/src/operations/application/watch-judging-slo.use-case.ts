import {
  JUDGING_SLO,
  sloState,
  type SloAlert,
  type SloCohort,
  type SloReport,
} from "../domain/slo.policy.js";

export interface SloRepository {
  cohort(from: number, to: number, withinMs: number): SloCohort;
  // Both return undefined when another process already made the change.
  fire(at: string, cohort: SloCohort): number | undefined;
  resolve(at: string): number | undefined;
  recent(): SloAlert[];
}

type LogAlert = (
  level: "info" | "error",
  event: string,
  id: string,
  fields: Record<string, string | number>,
) => void;

export class WatchJudgingSlo {
  constructor(
    private readonly alerts: SloRepository,
    private readonly now: () => Date,
    private readonly log?: LogAlert,
  ) {}

  execute(): SloReport {
    const { cohort, at } = this.measure();
    const state = sloState(cohort);
    const { accepted, met, missedTraceIds } = cohort;
    if (state === "missed") {
      const id = this.alerts.fire(at.toISOString(), cohort);
      if (id !== undefined)
        this.log?.("error", "slo.fired", `alert-${id}`, {
          accepted,
          met,
          traceIds: missedTraceIds.join(","),
        });
    } else if (state === "met") {
      const id = this.alerts.resolve(at.toISOString());
      if (id !== undefined)
        this.log?.("info", "slo.resolved", `alert-${id}`, { accepted, met });
    }
    return this.report(at, cohort);
  }

  read(): SloReport {
    const { at, cohort } = this.measure();
    return this.report(at, cohort);
  }

  private measure() {
    const at = this.now();
    const cohort = this.alerts.cohort(
      at.getTime() - JUDGING_SLO.cohortStartMs,
      at.getTime() - JUDGING_SLO.cohortEndMs,
      JUDGING_SLO.verdictWithinMs,
    );
    return { at, cohort };
  }

  private report(at: Date, { accepted, met }: SloCohort): SloReport {
    return {
      slo: {
        objective: JUDGING_SLO.objective,
        verdictWithinMs: JUDGING_SLO.verdictWithinMs,
        from: new Date(at.getTime() - JUDGING_SLO.cohortStartMs).toISOString(),
        to: new Date(at.getTime() - JUDGING_SLO.cohortEndMs).toISOString(),
        accepted,
        met,
        ratio: accepted === 0 ? null : met / accepted,
      },
      items: this.alerts.recent(),
    };
  }
}
