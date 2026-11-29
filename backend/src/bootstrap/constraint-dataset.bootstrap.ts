import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import type { CheckConstraints } from "../constraints/application/constraint-checker.port.js";
import type { ModelCallAudit } from "../constraints/application/model-call-audit.port.js";
import { createConfiguredModel } from "../constraints/infrastructure/openai-constraint-model.adapter.js";
import { runConstraintDatasetCommand } from "../constraints/presentation/constraint-dataset.command.js";
import { createLiveDatasetAudit } from "../constraints/presentation/live-dataset-audit.js";
import { analyzeCppInDocker } from "../judging/infrastructure/docker-cpp-sandbox.adapter.js";
import { judgeDatabasePath } from "./judge-database.configuration.js";

function auditKey(solution: string, constraint: string): string {
  return JSON.stringify([solution, constraint]);
}

process.umask(0o077);
try {
  const args = process.argv.slice(2);
  const modelOff = process.env.MODEL_OFF === "1";
  const recordPrompts = process.env.MODEL_AUDIT_PROMPTS === "1";
  const requireLiveAudit = process.env.MODEL_AUDIT_REQUIRE_REQUEST_ID === "1";
  const auditRunId = process.env.MODEL_AUDIT_RUN_ID;
  if (
    requireLiveAudit &&
    (modelOff || !process.env.MODEL_PROVIDER || !args[2] || !recordPrompts)
  ) {
    throw new Error(
      "Live audit requires a model provider, a call-log path, and MODEL_AUDIT_PROMPTS=1.",
    );
  }
  if (
    auditRunId &&
    (!requireLiveAudit || !/^[a-z0-9-]{1,40}$/.test(auditRunId))
  ) {
    throw new Error("MODEL_AUDIT_RUN_ID requires a valid live dataset audit.");
  }
  const liveAudit = requireLiveAudit ? createLiveDatasetAudit() : undefined;
  const audits = new Map<string, ModelCallAudit>();
  const model = createConfiguredModel({
    env: process.env,
    databasePath: judgeDatabasePath,
    ...(args[2] !== undefined && {
      audit: (record: ModelCallAudit) => {
        liveAudit?.observe(record);
        if (record.submissionId !== null) {
          audits.set(auditKey(record.submissionId, record.constraint), record);
        }
      },
    }),
  });
  try {
    const checker = createConstraintChecker({
      analyze: analyzeCppInDocker,
      modelOff,
      ...(model && { model: liveAudit?.guard(model.check) ?? model.check }),
    });
    const auditedChecker: CheckConstraints = async (...input) => {
      const decisions = await checker(...input);
      liveAudit?.assertComplete();
      return decisions;
    };
    await runConstraintDatasetCommand(args, auditedChecker, {
      takeModelAudit(solution, constraint) {
        const key = auditKey(solution, constraint);
        const audit = audits.get(key);
        audits.delete(key);
        return audit;
      },
      recordPrompts,
      ...(auditRunId && { budgetScope: `dev-eval:${auditRunId}` }),
    });
  } finally {
    model?.close();
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Constraint check failed",
  );
  process.exitCode = 1;
}
