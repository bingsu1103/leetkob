import { setTimeout as delay } from "node:timers/promises";

import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import { createConfiguredModel } from "../constraints/infrastructure/openai-constraint-model.adapter.js";
import { judgeNextSubmission } from "../judging/application/judge-next-submission.use-case.js";
import {
  analyzeCppInDocker,
  judgeInDocker,
} from "../judging/infrastructure/docker-cpp-sandbox.adapter.js";
import { SqliteSubmissionQueue } from "../submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { judgeDatabasePath } from "./judge-database.configuration.js";

process.umask(0o077);
const queue = new SqliteSubmissionQueue(judgeDatabasePath);
const model = createConfiguredModel({
  env: process.env,
  databasePath: judgeDatabasePath,
});
const checkConstraints = createConstraintChecker({
  analyze: analyzeCppInDocker,
  modelOff: process.env.MODEL_OFF === "1",
  ...(model ? { model: model.check } : {}),
});
let stopping = false;
const stop = () => {
  stopping = true;
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
console.info("Judge worker ready");

try {
  while (!stopping) {
    try {
      if (await judgeNextSubmission(queue, judgeInDocker, checkConstraints))
        continue;
    } catch (error) {
      console.error(
        "Judge attempt failed; the submission will be retried.",
        error,
      );
    }
    await delay(250);
  }
} finally {
  model?.close();
  queue.close();
}
