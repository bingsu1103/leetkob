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

export interface HardRuleCheck {
  submissionId: string;
  labId: string;
  durationMs: number;
  outcome: "ok" | "analysis-failed";
}

interface CheckerOptions {
  analyze: AnalyzeCpp;
  modelOff?: boolean;
  // This is an application use case. A provider adapter must sanitize its own inputs.
  model?: CheckSemanticConstraint;
  // Must not throw: telemetry cannot decide a verdict.
  observe?: (check: HardRuleCheck) => void;
}

export function createConstraintChecker({
  analyze,
  model,
  modelOff,
  observe,
}: CheckerOptions): CheckConstraints {
  return async (source, constraints, context) => {
    const rules = constraints.map((constraint) => ({
      constraint,
      ban: readBanList(constraint.text),
    }));
    const started = Date.now();
    const needsFacts = rules.some(({ ban }) => ban?.names.length);
    const facts = needsFacts ? await analyze(source) : undefined;
    if (observe && context?.submissionId && rules.some(({ ban }) => ban))
      observe({
        submissionId: context.submissionId,
        labId: context.labId,
        durationMs: Date.now() - started,
        outcome: needsFacts && !facts ? "analysis-failed" : "ok",
      });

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
        decisions.push({
          constraint: constraint.id,
          method: "model",
          verdict: verdict.verdict,
          evidence: verdict.evidence,
          ...(verdict.reason === undefined ? {} : { reason: verdict.reason }),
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
