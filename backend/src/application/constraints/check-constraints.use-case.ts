import {
  evaluateBanList,
  readBanList,
  type CppFact,
} from "../../domain/constraints/ban-list.policy.js";
import type {
  Constraint,
  ConstraintVerdict,
} from "../../domain/constraints/constraint.model.js";
import type {
  CheckConstraints,
  ConstraintDecision,
} from "./constraint-checker.port.js";

type AnalyzeCpp = (source: string) => Promise<readonly CppFact[] | undefined>;

interface CheckerOptions {
  analyze: AnalyzeCpp;
  modelOff?: boolean;
  // This is an application use case. A provider adapter must sanitize its own inputs.
  model?: (
    source: string,
    constraint: Constraint,
  ) => Promise<ConstraintVerdict>;
}

export function createConstraintChecker({
  analyze,
  model,
  modelOff,
}: CheckerOptions): CheckConstraints {
  return async (source, constraints) => {
    const rules = constraints.map((constraint) => ({
      constraint,
      ban: readBanList(constraint.text),
    }));
    const facts = rules.some(({ ban }) => ban?.names.length)
      ? await analyze(source)
      : undefined;

    const decisions: ConstraintDecision[] = [];
    for (const { constraint, ban } of rules) {
      if (ban) {
        decisions.push({
          constraint: constraint.id,
          method: "hard-rule",
          ...evaluateBanList(ban, source, facts),
        });
      } else if (!modelOff && model) {
        decisions.push({
          constraint: constraint.id,
          method: "model",
          ...(await model(source, constraint)),
        });
      } else {
        decisions.push({
          constraint: constraint.id,
          method: modelOff ? "model-off" : "model-unavailable",
          verdict: "unsure",
          evidence: [],
        });
      }
    }
    return decisions;
  };
}
