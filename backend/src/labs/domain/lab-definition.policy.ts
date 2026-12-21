import {
  type LabClassification,
  parseClassification,
} from "./lab-classification.policy.js";
import type { Constraint } from "../../constraints/domain/constraint.model.js";
import type { JudgeCase } from "../../judging/domain/judge.model.js";

export const MAX_LABS_PER_CLASS = 200;

interface LabDefinition extends LabClassification {
  title: string;
  statement: string;
  deadline: Date;
  tests: readonly JudgeCase[];
  constraints: readonly Constraint[];
}

function hasKeys(
  value: unknown,
  keys: readonly string[],
  optionalKeys: readonly string[] = [],
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every(
      (key) => keys.includes(key) || optionalKeys.includes(key),
    ) &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function boundedString(value: unknown, limit: number): value is string {
  return (
    typeof value === "string" && new TextEncoder().encode(value).length <= limit
  );
}

function isJudgeCase(value: unknown): value is JudgeCase {
  return (
    hasKeys(value, ["input", "expectedOutput"]) &&
    boundedString(value.input, 64 * 1024) &&
    boundedString(value.expectedOutput, 64 * 1024)
  );
}

function isConstraint(value: unknown): value is Constraint {
  return (
    hasKeys(value, ["id", "text", "deduction"]) &&
    typeof value.id === "string" &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(value.id) &&
    boundedString(value.text, 2048) &&
    value.text.trim() !== "" &&
    typeof value.deduction === "number" &&
    Number.isFinite(value.deduction) &&
    value.deduction >= 0 &&
    value.deduction <= 10
  );
}

export function parseLabDefinition(value: unknown): LabDefinition | undefined {
  if (
    !hasKeys(
      value,
      ["title", "statement", "deadline", "tests", "constraints"],
      ["outputComparison", "difficulty", "topics"],
    )
  ) {
    return undefined;
  }
  const { title, statement, deadline, tests, constraints, outputComparison } =
    value;
  if (
    !boundedString(title, 200) ||
    title.trim() === "" ||
    !boundedString(statement, 32 * 1024) ||
    statement.trim() === "" ||
    typeof deadline !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(deadline) ||
    !Array.isArray(tests) ||
    tests.length === 0 ||
    tests.length > 24 ||
    !tests.every(isJudgeCase) ||
    !Array.isArray(constraints) ||
    constraints.length > 12 ||
    !constraints.every(isConstraint) ||
    new Set(constraints.map(({ id }) => id)).size !== constraints.length ||
    (outputComparison !== undefined &&
      outputComparison !== "exact" &&
      outputComparison !== "ignore-trailing-whitespace")
  ) {
    return undefined;
  }
  const parsed = new Date(deadline);
  const canonical = deadline.includes(".")
    ? deadline
    : deadline.replace(/Z$/, ".000Z");
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString() !== canonical
  ) {
    return undefined;
  }
  const classification = parseClassification(value);
  if (!classification) return undefined;
  return {
    ...classification,
    title: title.trim(),
    statement,
    deadline: parsed,
    tests: tests.map(({ input, expectedOutput }) => ({
      input,
      expectedOutput,
      ...(outputComparison === "ignore-trailing-whitespace"
        ? { outputComparison }
        : {}),
    })),
    constraints,
  };
}
