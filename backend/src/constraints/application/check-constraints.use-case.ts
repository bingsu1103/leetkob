import {
  evaluateBanList,
  readBanList,
  type CppFact,
} from "../domain/ban-list.policy.js";
import type { ConstraintVerdict } from "../domain/constraint.model.js";
import type {
  CheckConstraints,
  CheckSemanticConstraint,
  ConstraintDecision,
} from "./constraint-checker.port.js";

type AnalyzeCpp = (source: string) => Promise<readonly CppFact[] | undefined>;

interface CheckerOptions {
  analyze: AnalyzeCpp;
  modelOff?: boolean;
  // This is an application use case. A provider adapter must sanitize its own inputs.
  model?: CheckSemanticConstraint;
}

export function createConstraintChecker({
  analyze,
  model,
  modelOff,
}: CheckerOptions): CheckConstraints {
  return async (source, constraints, context) => {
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
        let verdict: ConstraintVerdict;
        try {
          verdict =
            context === undefined
              ? await model(source, constraint)
              : await model(source, constraint, context);
        } catch {
          verdict = {
            verdict: "unsure",
            evidence: [],
            reason: "model-provider-error",
          };
        }
        if (verdict.verdict === "violation") {
          verdict = { verdict: "unsure", evidence: [], reason: "model-unsure" };
        }
        decisions.push({
          constraint: constraint.id,
          method: "model",
          ...verdict,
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
