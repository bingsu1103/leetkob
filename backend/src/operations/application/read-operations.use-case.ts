import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  LabBudget,
  OperationEvent,
  OperationsReportKind,
  Overview,
} from "../domain/operations.model.js";

export interface OperationsReadModel {
  overview(now: Date): Overview;
  budget(labId: string): LabBudget;
  events(traceId: string | null): OperationEvent[];
  reports(kind: OperationsReportKind): object[];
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
  ) {}

  overview(user: AuthenticatedUser | null) {
    administrator(user);
    return this.ops.overview(this.now());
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
