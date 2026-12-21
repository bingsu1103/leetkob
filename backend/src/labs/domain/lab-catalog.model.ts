import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeCase } from "../../judging/domain/judge.model.js";
import type { LabClassification } from "./lab-classification.policy.js";

export interface DraftDefinition extends LabClassification {
  title: string;
  statement: string;
  deadline: string;
  tests: readonly JudgeCase[];
  constraints: readonly Constraint[];
  outputComparison: "exact" | "ignore-trailing-whitespace";
}

export interface LabDraft {
  id: string;
  classId: string;
  version: number;
  definition: DraftDefinition;
  openedLabId: string | null;
}

export type LabStatus = "draft" | "open" | "closed" | "published";

export interface LabSummary extends LabClassification {
  id: string;
  classId: string;
  title: string;
  deadline: string;
  status: LabStatus;
}

export interface LabTemplate {
  id: string;
  title: string;
  classId: string;
  definition: DraftDefinition;
}
