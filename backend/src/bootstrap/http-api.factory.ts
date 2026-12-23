import "reflect-metadata";
import { DatabaseSync } from "node:sqlite";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  ExpressAdapter,
  type NestExpressApplication,
} from "@nestjs/platform-express";

import type { HttpApiOptions } from "./http-api.options.js";
import { AppealsModule } from "../appeals/appeals.module.js";
import { SqliteAppealRepository } from "../appeals/infrastructure/sqlite-appeal.repository.js";
import { ReadGradebook } from "../grades/application/read-gradebook.use-case.js";
import { ReadPublicationReadiness } from "../grades/application/read-publication-readiness.use-case.js";
import { GradesModule } from "../grades/grades.module.js";
import {
  createGradeTables,
  gradeCandidates,
  SqliteGradeRepository,
} from "../grades/infrastructure/sqlite-grade.repository.js";
import { migrateClasses } from "./sqlite-migrations.js";
import { ClassesModule } from "../classes/classes.module.js";
import { SqliteClassRepository } from "../classes/infrastructure/sqlite-class.repository.js";
import { SessionService } from "../identity/application/session.service.js";
import { IdentityModule } from "../identity/identity.module.js";
import { nodeIdentityCrypto } from "../identity/infrastructure/node-identity-crypto.js";
import { SqliteIdentityRepository } from "../identity/infrastructure/sqlite-identity.repository.js";
import { sessionToken } from "../identity/presentation/session.controller.js";
import { LabPreflightService } from "../judging/application/judge-preflight.use-case.js";
import { SqlitePreflightQueue } from "../judging/infrastructure/sqlite-preflight.adapter.js";
import { SqliteRubricRecheckQueue } from "../judging/infrastructure/sqlite-rubric-recheck.adapter.js";
import { requireClassTa } from "../labs/application/create-lab.use-case.js";
import { LabDraftService } from "../labs/application/lab-draft.service.js";
import { RubricRevisionService } from "../labs/application/revise-lab-rubric.use-case.js";
import { SqliteLabCatalogRepository } from "../labs/infrastructure/sqlite-lab-catalog.repository.js";
import type { SqliteLabRepository } from "../labs/infrastructure/sqlite-lab.repository.js";
import { DeliverNotifications } from "../notifications/application/deliver-notifications.use-case.js";
import { SqliteNotificationRepository } from "../notifications/infrastructure/sqlite-notification.repository.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { ReadOperations } from "../operations/application/read-operations.use-case.js";
import { WatchJudgingSlo } from "../operations/application/watch-judging-slo.use-case.js";
import { SqliteSloRepository } from "../operations/infrastructure/sqlite-slo.repository.js";
import { OperationsModule } from "../operations/operations.module.js";
import { SqliteOperationsRepository } from "../operations/infrastructure/sqlite-operations.repository.js";
import { RequestMeter } from "../operations/infrastructure/request-meter.adapter.js";
import {
  createEventLog,
  createLog,
} from "../operations/infrastructure/structured-log.adapter.js";
import {
  migrateTelemetry,
  recordEvent,
} from "../operations/infrastructure/telemetry.adapter.js";
import { LabsModule } from "../labs/labs.module.js";
import { ReviewsModule } from "../reviews/reviews.module.js";
import { ReadReviewWorklist } from "../reviews/application/read-review-worklist.use-case.js";
import { SqliteReviewWorklistRepository } from "../reviews/infrastructure/sqlite-review-worklist.repository.js";
import { SqliteReviewRepository } from "../reviews/infrastructure/sqlite-review.repository.js";
import { HealthController } from "../shared/presentation/http/health.controller.js";
import { configureHttpServer } from "../shared/presentation/http/http-server.configuration.js";
import { SubmissionsModule } from "../submissions/submissions.module.js";
import { SqliteProgressRepository } from "../submissions/infrastructure/sqlite-progress.repository.js";
import { SqliteSubmissionHistoryRepository } from "../submissions/infrastructure/sqlite-submission-history.repository.js";

const REQUEST_FLUSH_MS = 5_000;

function canSnapshot(
  store: HttpApiOptions["store"],
): store is HttpApiOptions["store"] &
  Pick<SqliteLabRepository, "usePublicationEffects"> {
  return (
    "usePublicationEffects" in store &&
    typeof store.usePublicationEffects === "function"
  );
}

export async function createHttpApi(
  options: HttpApiOptions,
): Promise<NestExpressApplication> {
  const { store, queue, reviews } = options;
  const now = options.now ?? (() => new Date());
  const classDatabase =
    options.classDatabasePath === undefined
      ? undefined
      : new DatabaseSync(options.classDatabasePath);
  if (classDatabase) {
    classDatabase.exec("PRAGMA busy_timeout = 5000");
    migrateClasses(classDatabase);
  }
  const classes = classDatabase
    ? new SqliteClassRepository(classDatabase)
    : undefined;
  const drafts = classDatabase
    ? new LabDraftService(
        new SqliteLabCatalogRepository(classDatabase),
        store,
        now,
      )
    : undefined;
  const preflightQueue =
    options.classDatabasePath && drafts
      ? new SqlitePreflightQueue(options.classDatabasePath)
      : undefined;
  const preflight =
    drafts && preflightQueue
      ? new LabPreflightService(
          drafts.preflightDraft.bind(drafts),
          preflightQueue,
          () => now().getTime(),
        )
      : undefined;
  const rubricQueue =
    queue && options.classDatabasePath
      ? new SqliteRubricRecheckQueue(options.classDatabasePath)
      : undefined;
  const rubric = rubricQueue
    ? new RubricRevisionService(store, rubricQueue, now)
    : undefined;
  const labs = LabsModule.register(
    store,
    now,
    reviews,
    drafts,
    preflight,
    rubric,
  );
  const gradeStore =
    classDatabase && queue
      ? new SqliteGradeRepository(classDatabase)
      : undefined;
  if (classDatabase && gradeStore) {
    createGradeTables(classDatabase);
    gradeStore.backfill();
    if (canSnapshot(store))
      store.usePublicationEffects({
        pending: (database, id) =>
          new SqliteReviewRepository(database).countPending(id),
        record: (database, lab) =>
          new SqliteGradeRepository(database).snapshot(lab, true),
      });
  }
  const gradeModule =
    gradeStore && reviews
      ? GradesModule.register(
          new ReadGradebook(gradeStore, store),
          new ReadPublicationReadiness(
            store,
            now,
            gradeStore.pendingJudge.bind(gradeStore),
            reviews.countPending.bind(reviews),
            gradeStore.pendingRechecks.bind(gradeStore),
          ),
        )
      : undefined;
  const appeals =
    classDatabase && gradeStore
      ? new SqliteAppealRepository(classDatabase, {
          findGrade: (database, submissionId) =>
            new SqliteGradeRepository(database).read(submissionId),
          appendGradeRevision: (database, grade, adjustment) =>
            new SqliteGradeRepository(database).append(grade, adjustment),
          isClassMember: (database, user, classId) =>
            user.role !== "admin" &&
            new SqliteClassRepository(database).isMember(
              classId,
              user.id,
              user.role,
            ),
          appendResolvedEvent: (database, event) => {
            database
              .prepare("INSERT INTO app_outbox VALUES (?, ?, ?, ?, ?, ?)")
              .run(
                event.id,
                event.kind,
                event.occurredAt,
                event.subjectId,
                event.classId,
                event.recipientId,
              );
          },
        })
      : undefined;
  if (classDatabase && queue) migrateTelemetry(classDatabase);
  const { writeLog } = options;
  const log = writeLog && createLog("api", writeLog);
  const eventLog = writeLog && createEventLog("api", writeLog);
  const meter =
    classDatabase && queue ? new RequestMeter(classDatabase) : undefined;
  const flushRequests = () => {
    try {
      meter?.flush();
    } catch {
      // The counts stay in memory for the next flush.
      log?.("error", "metrics.flush-failed", "api");
    }
  };
  const slo =
    classDatabase && queue
      ? new WatchJudgingSlo(new SqliteSloRepository(classDatabase), now, log)
      : undefined;
  const operations =
    classDatabase && slo
      ? new ReadOperations(
          new SqliteOperationsRepository(
            classDatabase,
            options.labBudgetCapUsd ?? 0.5,
            options.operationsReportDirectory ?? "tmp/operations",
            undefined,
            undefined,
            flushRequests,
          ),
          store,
          now,
          slo,
        )
      : undefined;
  const secureSessions = options.identitySecureCookies ?? false;
  const notifications =
    classDatabase && queue
      ? new SqliteNotificationRepository(classDatabase, gradeCandidates)
      : undefined;
  const delivery = notifications
    ? new DeliverNotifications(notifications, now)
    : undefined;
  const submissionHistory =
    options.submissionHistory ??
    (classDatabase && queue
      ? new SqliteSubmissionHistoryRepository(classDatabase)
      : undefined);
  const identity =
    options.identityDatabasePath === undefined
      ? undefined
      : new SqliteIdentityRepository(options.identityDatabasePath);
  const sessions = identity
    ? new SessionService(identity, nodeIdentityCrypto, now)
    : undefined;

  @Module({
    imports: [
      labs,
      ...(operations ? [OperationsModule.register(operations)] : []),
      ...(gradeModule ? [gradeModule] : []),
      ...(appeals ? [AppealsModule.register(appeals, now)] : []),
      ...(notifications
        ? [
            NotificationsModule.register(notifications, now, () => {
              delivery?.execute();
            }),
          ]
        : []),
      ...(classes ? [ClassesModule.register(classes, now)] : []),
      ...(identity && sessions
        ? [
            IdentityModule.register(
              identity,
              nodeIdentityCrypto,
              sessions,
              now,
              secureSessions,
            ),
          ]
        : []),
      ...(queue
        ? [
            SubmissionsModule.register(
              labs,
              queue,
              now,
              reviews,
              gradeStore,
              submissionHistory,
              classDatabase
                ? new SqliteProgressRepository(classDatabase)
                : undefined,
            ),
          ]
        : []),
      ...(reviews
        ? [
            ReviewsModule.register(
              labs,
              reviews,
              now,
              classDatabase
                ? new ReadReviewWorklist(
                    new SqliteReviewWorklistRepository(classDatabase),
                    reviews,
                    now,
                  )
                : undefined,
            ),
          ]
        : []),
    ],
    controllers: [HealthController],
    providers: [
      { provide: "RELEASE_REVISION", useValue: options.revision ?? "unknown" },
    ],
  })
  class HttpApiModule {}

  const app = await NestFactory.create(HttpApiModule, new ExpressAdapter(), {
    bodyParser: false,
    ...(options.logger ? {} : { logger: false }),
  });
  configureHttpServer(app, {
    staticRoot: options.staticRoot,
    accessCodeSecret: options.accessCodeSecret,
    logReceipt:
      classDatabase && operations
        ? (traceId, requestId, durationMs) => {
            recordEvent(classDatabase, eventLog, {
              kind: "submission.received",
              traceId,
              requestId,
              durationMs,
              occurredAt: now().toISOString(),
            });
          }
        : undefined,
    observeRequest: meter
      ? ({ requestId, ...request }) => {
          meter.record(now().getTime(), request.route, request.status);
          log?.(
            request.status >= 500 ? "error" : "info",
            "http.request",
            requestId,
            request,
          );
        }
      : undefined,
    sessionAuthentication: sessions
      ? {
          secure: secureSessions,
          hasCookie: (cookie) => sessionToken(cookie) !== undefined,
          account: (cookie) =>
            sessions.authenticatedAccount(sessionToken(cookie)),
        }
      : undefined,
    authorizeLabCreation: (user, classId) =>
      requireClassTa(store, user, classId),
    authorizeDraft: drafts
      ? (user, id) => drafts.authorizeDraft(user, id)
      : undefined,
  });
  await app.init();
  if (identity) app.getHttpServer().once("close", () => identity.close());
  if (classDatabase) {
    const flushing = setInterval(flushRequests, REQUEST_FLUSH_MS);
    flushing.unref();
    const watching =
      slo && options.sloIntervalMs !== undefined
        ? setInterval(() => {
            try {
              slo.execute();
            } catch {
              log?.("error", "slo.evaluation-failed", "api");
            }
          }, options.sloIntervalMs)
        : undefined;
    watching?.unref();
    app.getHttpServer().once("close", () => {
      clearInterval(flushing);
      clearInterval(watching);
      flushRequests();
      classDatabase.close();
    });
  }
  if (preflightQueue)
    app.getHttpServer().once("close", () => preflightQueue.close());
  if (rubricQueue) app.getHttpServer().once("close", () => rubricQueue.close());
  return app;
}
