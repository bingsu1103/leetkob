import { parseClassification } from "./lab-classification.policy.js";
import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeCase } from "../../judging/domain/judge.model.js";
import type { DraftDefinition } from "./lab-catalog.model.js";

const encoder = new TextEncoder();
function text(value: unknown, bytes: number): value is string {
  return typeof value === "string" && encoder.encode(value).length <= bytes;
}

function test(value: unknown): value is JudgeCase {
  return (
    typeof value === "object" &&
    value !== null &&
    "input" in value &&
    text(value.input, 64 * 1024) &&
    "expectedOutput" in value &&
    text(value.expectedOutput, 64 * 1024)
  );
}

function constraint(value: unknown): value is Constraint {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    text(value.id, 64) &&
    "text" in value &&
    text(value.text, 2048) &&
    "deduction" in value &&
    typeof value.deduction === "number" &&
    Number.isFinite(value.deduction) &&
    value.deduction >= 0 &&
    value.deduction <= 10
  );
}

export function parseDraft(value: unknown): DraftDefinition | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  if (
    !("title" in value) ||
    !text(value.title, 200) ||
    !("statement" in value) ||
    !text(value.statement, 32 * 1024) ||
    !("deadline" in value) ||
    !text(value.deadline, 32) ||
    !("tests" in value) ||
    !Array.isArray(value.tests) ||
    value.tests.length > 24 ||
    !value.tests.every(test) ||
    !("constraints" in value) ||
    !Array.isArray(value.constraints) ||
    value.constraints.length > 12 ||
    !value.constraints.every(constraint)
  )
    return undefined;
  const outputComparison =
    "outputComparison" in value ? value.outputComparison : "exact";
  if (
    outputComparison !== "exact" &&
    outputComparison !== "ignore-trailing-whitespace"
  )
    return undefined;
  const deadline = value.deadline;
  if (
    deadline &&
    (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(deadline) ||
      !Number.isFinite(Date.parse(deadline)))
  )
    return undefined;

  const classification = parseClassification(value);
  if (!classification) return undefined;
  return {
    ...classification,
    title: value.title,
    statement: value.statement,
    deadline,
    tests: value.tests.map(({ input, expectedOutput }) => ({
      input,
      expectedOutput,
    })),
    constraints: value.constraints.map(({ id, text, deduction }) => ({
      id,
      text,
      deduction,
    })),
    outputComparison,
  };
}
