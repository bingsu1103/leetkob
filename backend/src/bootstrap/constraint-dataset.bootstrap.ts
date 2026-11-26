import { createConstraintChecker } from "../application/constraints/check-constraints.use-case.js";
import { analyzeCppInDocker } from "../infrastructure/sandbox/docker-cpp-sandbox.adapter.js";
import { runConstraintDatasetCommand } from "../presentation/cli/constraint-dataset.command.js";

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
