import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import {
  checkConstraintDataset,
  isDatasetSubmission,
} from "../constraints/presentation/constraint-dataset.command.js";
import { analyzeCppInOfflineImage } from "../judging/infrastructure/offline-cpp-analysis.adapter.js";

try {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > 32 * 1024 * 1024) {
      throw new Error("Dataset exceeds the 32 MiB transport limit.");
    }
    chunks.push(chunk);
  }
  const submissions: unknown = JSON.parse(
    Buffer.concat(chunks).toString("utf8"),
  );
  if (!Array.isArray(submissions) || !submissions.every(isDatasetSubmission)) {
    throw new Error("Invalid offline checker input.");
  }

  const checker = createConstraintChecker({
    analyze: analyzeCppInOfflineImage,
    modelOff: true,
  });
  const reports = await checkConstraintDataset(submissions, checker);
  process.stdout.write(JSON.stringify(reports));
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Offline checker failed.",
  );
  process.exitCode = 1;
}
