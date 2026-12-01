import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { LabRepository } from "./lab-repository.port.js";
import { ReadLabUseCase } from "./read-lab.use-case.js";
import type {
  RubricConstraint,
  RubricRevisionRepository,
} from "./rubric-revision.port.js";

type Change = { constraintId: string } & (
  | { remove: true }
  | { remove: false; deduction?: number; clarification?: string }
);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonemptyText(value: unknown, bytes: number): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    new TextEncoder().encode(value).length <= bytes
  );
}

function parseChange(value: unknown): Change {
  if (
    !record(value) ||
    Object.keys(value).some(
      (key) =>
        !["constraintId", "remove", "deduction", "clarification"].includes(key),
    )
  ) {
    throw new ApplicationError("invalid-rubric-revision");
  }
  const { constraintId, remove, deduction, clarification } = value;
  if (
    typeof constraintId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(constraintId)
  ) {
    throw new ApplicationError("invalid-rubric-revision");
  }
  if (
    remove === true &&
    deduction === undefined &&
    clarification === undefined
  ) {
    return { constraintId, remove };
  }
  if (
    remove !== undefined ||
    (deduction === undefined && clarification === undefined) ||
    (deduction !== undefined &&
      (typeof deduction !== "number" ||
        !Number.isFinite(deduction) ||
        deduction < 0 ||
        deduction > 10)) ||
    (clarification !== undefined && !nonemptyText(clarification, 2048))
  ) {
    throw new ApplicationError("invalid-rubric-revision");
  }
  return {
    constraintId,
    remove: false,
    ...(deduction === undefined ? {} : { deduction }),
    ...(clarification === undefined
      ? {}
      : { clarification: clarification.trim() }),
  };
}

function parseUpdate(body: unknown) {
  if (!record(body) || Object.keys(body).length !== 3)
    throw new ApplicationError("invalid-rubric-revision");
  const { expectedVersion, reason, changes } = body;
  if (
    typeof expectedVersion !== "number" ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1 ||
    !nonemptyText(reason, 1000) ||
    !Array.isArray(changes) ||
    changes.length === 0 ||
    changes.length > 12
  ) {
    throw new ApplicationError("invalid-rubric-revision");
  }
  const parsed = (changes as unknown[]).map(parseChange);
  if (
    new Set(parsed.map(({ constraintId }) => constraintId)).size !==
    parsed.length
  ) {
    throw new ApplicationError("invalid-rubric-revision");
  }
  return { expectedVersion, reason: reason.trim(), changes: parsed };
}

function changeRubric(
  current: readonly RubricConstraint[],
  changes: readonly Change[],
) {
  const byId = new Map(changes.map((change) => [change.constraintId, change]));
  const next: RubricConstraint[] = [];
  let changed = false;
  for (const constraint of current) {
    const change = byId.get(constraint.id);
    byId.delete(constraint.id);
    if (change?.remove) {
      changed = true;
      continue;
    }
    const deduction = change?.deduction ?? constraint.deduction;
    const clarification = change?.clarification ?? constraint.clarification;
    if (deduction > constraint.deduction)
      throw new ApplicationError("rubric-change-not-allowed");
    changed ||=
      deduction !== constraint.deduction ||
      clarification !== constraint.clarification;
    next.push({
      ...constraint,
      deduction,
      ...(clarification === undefined ? {} : { clarification }),
    });
  }
  if (byId.size || !changed)
    throw new ApplicationError("rubric-change-not-allowed");
  return next;
}

export class RubricRevisionService {
  private readonly readLab: ReadLabUseCase;

  constructor(
    labs: LabRepository,
    private readonly repository: RubricRevisionRepository,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.readLab = new ReadLabUseCase(labs);
  }

  history(user: AuthenticatedUser | null, labId: string) {
    this.readLab.execute(user, labId);
    return { items: this.repository.history(labId) };
  }

  revise(user: AuthenticatedUser | null, labId: string, body: unknown) {
    if (user === null) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");
    const visible = this.readLab.execute(user, labId);
    if (visible.publishedAt !== null)
      throw new ApplicationError("reviews-closed");
    const { expectedVersion, reason, changes } = parseUpdate(body);
    return this.repository.revise(labId, {
      expectedVersion,
      changedAt: this.now().toISOString(),
      changedBy: user.id,
      reason,
      apply: (current) => changeRubric(current, changes),
    });
  }
}
