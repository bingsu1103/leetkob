import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import type { ModelCallAudit } from "../constraints/application/model-call-audit.port.js";
import { createConfiguredModel } from "../constraints/infrastructure/openai-constraint-model.adapter.js";
import { runConstraintDatasetCommand } from "../constraints/presentation/constraint-dataset.command.js";
import { analyzeCppInDocker } from "../judging/infrastructure/docker-cpp-sandbox.adapter.js";
import { judgeDatabasePath } from "./judge-database.configuration.js";

function auditKey(solution: string, constraint: string): string {
  return JSON.stringify([solution, constraint]);
}

process.umask(0o077);
try {
  const args = process.argv.slice(2);
  const audits = new Map<string, ModelCallAudit>();
  const model = createConfiguredModel({
    env: process.env,
    databasePath: judgeDatabasePath,
    ...(args[2] !== undefined && {
      audit: (record: ModelCallAudit) => {
        if (record.submissionId !== null) {
          audits.set(auditKey(record.submissionId, record.constraint), record);
        }
      },
    }),
  });
  try {
    const checker = createConstraintChecker({
      analyze: analyzeCppInDocker,
      modelOff: process.env.MODEL_OFF === "1",
      ...(model && { model: model.check }),
    });
    await runConstraintDatasetCommand(args, checker, {
      takeModelAudit(solution, constraint) {
        const key = auditKey(solution, constraint);
        const audit = audits.get(key);
        audits.delete(key);
        return audit;
      },
      recordPrompts: process.env.MODEL_AUDIT_PROMPTS === "1",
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
