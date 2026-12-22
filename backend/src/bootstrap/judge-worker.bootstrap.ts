import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { gradeCandidates } from "../grades/infrastructure/sqlite-grade.repository.js";
import { SqliteIdentityRepository } from "../identity/infrastructure/sqlite-identity.repository.js";
import { DeliverNotifications } from "../notifications/application/deliver-notifications.use-case.js";
import { SqliteNotificationRepository } from "../notifications/infrastructure/sqlite-notification.repository.js";
import {
  createEventLog,
  createLog,
} from "../operations/infrastructure/structured-log.adapter.js";
import {
  createWorkerTelemetry,
  recordEvent,
  WorkerHeartbeat,
} from "../operations/infrastructure/telemetry.adapter.js";

import { createConstraintChecker } from "../constraints/application/check-constraints.use-case.js";
import { createConfiguredModel } from "../constraints/infrastructure/openai-constraint-model.adapter.js";
import { judgeNextSubmission } from "../judging/application/judge-next-submission.use-case.js";
import { judgeNextPreflight } from "../judging/application/judge-preflight.use-case.js";
import { recheckNextConstraints } from "../judging/application/recheck-constraints.use-case.js";
import { SqlitePreflightQueue } from "../judging/infrastructure/sqlite-preflight.adapter.js";
import { SqliteRubricRecheckQueue } from "../judging/infrastructure/sqlite-rubric-recheck.adapter.js";
import {
  analyzeCppInDocker,
  judgeInDocker,
  removeStaleContainers,
} from "../judging/infrastructure/docker-cpp-sandbox.adapter.js";
import { SqliteSubmissionQueue } from "../submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { judgeDatabasePath } from "./judge-database.configuration.js";

process.umask(0o077);
const log = createLog("worker");
const logEvent = createEventLog("worker");
const queue = new SqliteSubmissionQueue(judgeDatabasePath, undefined, logEvent);
const preflight = new SqlitePreflightQueue(judgeDatabasePath);
const rubric = new SqliteRubricRecheckQueue(judgeDatabasePath);
const signals = new DatabaseSync(judgeDatabasePath);
signals.exec("PRAGMA busy_timeout = 5000");
const telemetry = createWorkerTelemetry(signals, logEvent);
const heartbeat = new WorkerHeartbeat(signals);
const notifications = new DeliverNotifications(
  new SqliteNotificationRepository(signals, gradeCandidates),
  () => new Date(),
);

function maintain() {
  try {
    heartbeat.pulse(Date.now());
    const tables = signals
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_schema WHERE name IN ('labs', 'lab_class_members', 'published_grades', 'appeals')",
      )
      .get() as { count: number };
    if (tables.count === 4) notifications.execute();
  } catch {
    log("error", "worker.maintenance-failed", heartbeat.id);
  }
}

maintain();
const maintenance = setInterval(maintain, 15_000);
const model = createConfiguredModel({
  env: process.env,
  databasePath: judgeDatabasePath,
  audit: (call) => {
    telemetry.modelCall(call);
    if (call.submissionId && call.balanceChargeUsd !== undefined) {
      log("info", "model.billing", call.submissionId, {
        providerRequestId: call.providerRequestId,
        balanceChargeUsd: call.balanceChargeUsd,
        allowanceUsd: call.allowanceUsd,
      });
    }
  },
});
const identities = model
  ? new SqliteIdentityRepository(judgeDatabasePath)
  : undefined;
const checkConstraints = createConstraintChecker({
  analyze: analyzeCppInDocker,
  modelOff: process.env.MODEL_OFF === "1",
  observe: telemetry.hardRules,
  ...(model && identities
    ? {
        model: (source, constraint, context) => {
          const studentId = context?.identities?.[0];
          return model.check(
            source,
            constraint,
            context && studentId
              ? {
                  ...context,
                  identities: [
                    ...(context.identities ?? []),
                    ...identities.studentAliases(studentId),
                  ],
                }
              : context,
          );
        },
      }
    : {}),
});
let stopping = false;
const stop = () => {
  stopping = true;
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
const CLEANUP_MS = 60_000;
let nextCleanup = 0;
async function cleanUp() {
  if (Date.now() < nextCleanup) return;
  nextCleanup = Date.now() + CLEANUP_MS;
  try {
    await removeStaleContainers();
  } catch {
    log("error", "worker.cleanup-failed", heartbeat.id);
  }
}

log("info", "worker.ready", heartbeat.id);

try {
  while (!stopping) {
    await cleanUp();
    let submissionFailed = false;
    try {
      const judged = await judgeNextSubmission(
        queue,
        judgeInDocker,
        checkConstraints,
        (step) => {
          submissionFailed ||= step.kind === "judge.failed";
          telemetry.judgeStep(step);
        },
      );
      if (judged) continue;
      if (await recheckNextConstraints(rubric, checkConstraints)) continue;
      if (await judgeNextPreflight(preflight, judgeInDocker)) continue;
    } catch {
      // A claimed submission already recorded the failure under its own ID.
      if (!submissionFailed)
        recordEvent(signals, logEvent, {
          kind: "judge.failed",
          traceId: heartbeat.id,
          requestId: null,
          durationMs: null,
          occurredAt: new Date().toISOString(),
        });
    }
    await delay(250);
  }
} finally {
  clearInterval(maintenance);
  signals.close();
  model?.close();
  identities?.close();
  queue.close();
  preflight.close();
  rubric.close();
}
