import type { CheckSemanticConstraint } from "../application/constraint-checker.port.js";
import type { ModelCallAudit } from "../application/model-call-audit.port.js";

export function createLiveDatasetAudit() {
  const requestIds = new Set<string>();
  let failure: Error | undefined;

  return {
    observe(record: ModelCallAudit) {
      if (failure) return;
      const id = record.providerRequestId?.trim();
      if (
        !record.modelCalled ||
        !id ||
        requestIds.has(id) ||
        record.inputTokens === null ||
        record.outputTokens === null ||
        record.costUsd === null
      ) {
        failure = new Error(
          `Incomplete provider audit for ${record.submissionId ?? "unknown submission"}/${record.constraint} (${record.status}).`,
        );
        return;
      }
      requestIds.add(id);
    },
    guard(model: CheckSemanticConstraint): CheckSemanticConstraint {
      return async (...input) => {
        if (failure) throw failure;
        return model(...input);
      };
    },
    assertComplete() {
      if (failure) throw failure;
    },
  };
}
