import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import { readBanList } from "../constraints/domain/ban-list.policy.js";
import { createConfiguredModel } from "../constraints/infrastructure/openai-constraint-model.adapter.js";
import {
  checkConstraintDataset,
  isDatasetSubmission,
} from "../constraints/presentation/constraint-dataset.command.js";

try {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > 32 * 1024 * 1024)
      throw new Error("Dataset exceeds the 32 MiB transport limit.");
    chunks.push(chunk);
  }
  const input: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!Array.isArray(input) || !input.every(isDatasetSubmission))
    throw new Error("Invalid marking checker input.");

  const modelOff = process.env.MODEL_OFF === "1";
  const model = createConfiguredModel({
    env: process.env,
    databasePath: ":memory:",
  });
  if (!modelOff && !model)
    throw new Error("Configure a model provider or set MODEL_OFF=1.");
  try {
    const checker = createConstraintChecker({
      analyze: () => Promise.resolve(undefined),
      modelOff,
      ...(model && { model: model.check }),
    });
    // The transport drops ban-list constraints after the isolated hard-rule phase.
    // Reject them here rather than returning a verdict without compiler facts.
    if (
      input.some(({ constraints }) =>
        constraints.some(({ text }) => readBanList(text)),
      )
    )
      throw new Error("Marking model input contains a ban-list constraint.");
    const reports = await checkConstraintDataset(input, checker);
    process.stdout.write(JSON.stringify(reports));
  } finally {
    model?.close();
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Marking checker failed.",
  );
  process.exitCode = 1;
}
