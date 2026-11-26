import { setTimeout as delay } from "node:timers/promises";

import { createConstraintChecker } from "./application/check-constraints.js";
import { judgeNext } from "./application/judge-next.js";
import {
  analyzeCppInDocker,
  judgeInDocker,
} from "./infrastructure/docker-sandbox.js";
import { openSubmissionQueue } from "./infrastructure/sqlite-submission-queue.js";

process.umask(0o077);
const queue = openSubmissionQueue();
const checkConstraints = createConstraintChecker({
  analyze: analyzeCppInDocker,
  modelOff: process.env.MODEL_OFF === "1",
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
      if (await judgeNext(queue, judgeInDocker, checkConstraints)) continue;
    } catch (error) {
      console.error(
        "Judge attempt failed; the submission will be retried.",
        error,
      );
    }
    await delay(250);
  }
} finally {
  queue.close();
}
