import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  LabBudget,
  MetricsWindow,
  OperationEvent,
  OperationsMetrics,
  OperationsReportKind,
  Overview,
} from "../domain/operations.model.js";
import type { WatchJudgingSlo } from "./watch-judging-slo.use-case.js";

export interface OperationsReadModel {
  overview(now: Date): Overview;
  metrics(window: MetricsWindow): OperationsMetrics;
  budget(labId: string): LabBudget;
  events(traceId: string | null): OperationEvent[];
  reports(kind: OperationsReportKind): object[];
}

const DEFAULT_WINDOW_MS = 60 * 60_000;
const MAX_WINDOW_MS = 7 * 24 * 60 * 60_000;

function instant(value: unknown, fallback: Date): Date {
  if (value === undefined) return fallback;
  const parsed =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)
      ? new Date(value)
      : undefined;
  if (!parsed || Number.isNaN(parsed.getTime()))
    throw new ApplicationError("invalid-operations-query");
  return parsed;
}

function administrator(user: AuthenticatedUser | null) {
  if (!user) throw new ApplicationError("authentication-required");
  if (user.role !== "admin") throw new ApplicationError("admin-role-required");
}

export class ReadOperations {
  constructor(
    private readonly ops: OperationsReadModel,
    private readonly labs: LabRepository,
    private readonly now: () => Date,
    private readonly slo: Pick<WatchJudgingSlo, "read">,
  ) {}

  alerts(user: AuthenticatedUser | null) {
    administrator(user);
    return this.slo.read();
  }

  overview(user: AuthenticatedUser | null) {
    administrator(user);
    return this.ops.overview(this.now());
  }

  metrics(user: AuthenticatedUser | null, query: Record<string, unknown>) {
    administrator(user);
    const to = instant(query.to, this.now());
    const from = instant(
      query.from,
      new Date(to.getTime() - DEFAULT_WINDOW_MS),
    );
    const length = to.getTime() - from.getTime();
    if (length < 0 || length > MAX_WINDOW_MS)
      throw new ApplicationError("invalid-operations-query");
    return this.ops.metrics({ from, to });
  }

  budget(user: AuthenticatedUser | null, labId: string) {
    if (!user) throw new ApplicationError("authentication-required");
    const lab = this.labs.findLab(labId);
    if (
      !lab ||
      (user.role !== "admin" &&
        (user.role !== "ta" || !this.labs.isTaAssigned(user.id, lab.classId)))
    )
      throw new ApplicationError("ta-lab-not-found");
    return this.ops.budget(labId);
  }

  events(user: AuthenticatedUser | null, traceId: unknown) {
    administrator(user);
    if (
      traceId !== undefined &&
      (typeof traceId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(traceId))
    )
      throw new ApplicationError("invalid-operations-query");
    return {
      items: this.ops.events(typeof traceId === "string" ? traceId : null),
    };
  }

  reports(user: AuthenticatedUser | null, kind: string) {
    administrator(user);
    if (kind !== "load" && kind !== "eval" && kind !== "recovery")
      throw new ApplicationError("operations-not-found");
    return { items: this.ops.reports(kind) };
  }
}
