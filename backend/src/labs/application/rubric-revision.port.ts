import type { Constraint } from "../../constraints/domain/constraint.model.js";

export type RubricConstraint = Constraint;

export interface RubricRevision {
  labId: string;
  version: number;
  changedAt: string | null;
  changedBy: string | null;
  reason: string | null;
  constraints: readonly RubricConstraint[];
}

export interface RubricUpdate {
  expectedVersion: number;
  changedAt: string;
  changedBy: string;
  reason: string;
  apply(current: readonly RubricConstraint[]): readonly RubricConstraint[];
}

export interface RubricRevisionRepository {
  history(labId: string): readonly RubricRevision[];
  revise(labId: string, update: RubricUpdate): RubricRevision;
}
