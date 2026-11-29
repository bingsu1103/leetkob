import { describe, expect, it, vi } from "vitest";

import { createConstraintChecker } from "../backend/src/constraints/application/check-constraints.use-case.js";
import type { CheckSemanticConstraint } from "../backend/src/constraints/application/constraint-checker.port.js";
import type { ModelCallAudit } from "../backend/src/constraints/application/model-call-audit.port.js";
import { createLiveDatasetAudit } from "../backend/src/constraints/presentation/live-dataset-audit.js";

const record: ModelCallAudit = {
  labId: "lab",
  submissionId: "lab/sample",
  constraint: "C1",
  prompt: { instructions: "Fixture", input: "Synthetic input" },
  providerRequestId: "req_fixture",
  model: "fixture-model",
  modelCalled: true,
  inputTokens: 20,
  outputTokens: 5,
  costUsd: 0.0001,
  latencyMs: 15,
  status: "ok",
};

describe("required live dataset audit", () => {
  it("halts subsequent model calls before they reserve budget", async () => {
    const audit = createLiveDatasetAudit();
    const model = vi.fn<CheckSemanticConstraint>(() => {
      audit.observe({ ...record, providerRequestId: null });
      return Promise.resolve({ verdict: "pass", evidence: [] });
    });
    const checker = createConstraintChecker({
      analyze: vi.fn(),
      model: audit.guard(model),
    });

    await checker("int main() {}", [
      { id: "C1", text: "Use a single expression.", deduction: 1 },
      { id: "C2", text: "Use recursion.", deduction: 1 },
    ]);
    expect(model).toHaveBeenCalledTimes(1);
    expect(() => audit.assertComplete()).toThrow("Incomplete provider audit");
  });

  it("allows audited unsure predictions and rejects reused IDs", () => {
    const audit = createLiveDatasetAudit();
    audit.observe({ ...record, status: "invalid-response" });
    audit.assertComplete();
    audit.observe({ ...record, constraint: "C2" });
    expect(() => audit.assertComplete()).toThrow("lab/sample/C2");
  });

  it.each([
    { modelCalled: false, status: "budget-exhausted" },
    { inputTokens: null },
    { outputTokens: null },
    { costUsd: null },
  ] as const)("rejects incomplete accounting (%o)", (overrides) => {
    const audit = createLiveDatasetAudit();
    audit.observe({ ...record, ...overrides });
    expect(() => audit.assertComplete()).toThrow("lab/sample/C1");
  });
});
