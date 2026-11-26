import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import { analyzeCppInDocker } from "../judging/infrastructure/docker-cpp-sandbox.adapter.js";
import { runConstraintDatasetCommand } from "../constraints/presentation/constraint-dataset.command.js";

const checker = createConstraintChecker({
  analyze: analyzeCppInDocker,
  modelOff: process.env.MODEL_OFF === "1",
});

try {
  await runConstraintDatasetCommand(process.argv.slice(2), checker);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Constraint check failed",
  );
  process.exitCode = 1;
}
