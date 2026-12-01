import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  ExpressAdapter,
  type NestExpressApplication,
} from "@nestjs/platform-express";

import type { HttpApiOptions } from "./http-api.options.js";
import { SessionService } from "../identity/application/session.service.js";
import { IdentityModule } from "../identity/identity.module.js";
import { nodeIdentityCrypto } from "../identity/infrastructure/node-identity-crypto.js";
import { SqliteIdentityRepository } from "../identity/infrastructure/sqlite-identity.repository.js";
import { sessionToken } from "../identity/presentation/session.controller.js";
import { requireClassTa } from "../labs/application/create-lab.use-case.js";
import { LabsModule } from "../labs/labs.module.js";
import { ReviewsModule } from "../reviews/reviews.module.js";
import { HealthController } from "../shared/presentation/http/health.controller.js";
import { configureHttpServer } from "../shared/presentation/http/http-server.configuration.js";
import { SubmissionsModule } from "../submissions/submissions.module.js";

export async function createHttpApi(
  options: HttpApiOptions,
): Promise<NestExpressApplication> {
  const { store, queue, reviews } = options;
  const now = options.now ?? (() => new Date());
  const labs = LabsModule.register(store, now, reviews);
  const secureSessions = options.identitySecureCookies ?? false;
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
      ...(queue ? [SubmissionsModule.register(labs, queue, now, reviews)] : []),
      ...(reviews ? [ReviewsModule.register(labs, reviews, now)] : []),
    ],
    controllers: [HealthController],
  })
  class HttpApiModule {}

  const app = await NestFactory.create(HttpApiModule, new ExpressAdapter(), {
    bodyParser: false,
    ...(options.logger ? {} : { logger: false }),
  });
  configureHttpServer(app, {
    staticRoot: options.staticRoot,
    accessCodeSecret: options.accessCodeSecret,
    sessionAuthentication: sessions
      ? {
          secure: secureSessions,
          hasCookie: (cookie) => sessionToken(cookie) !== undefined,
          user: (cookie) => sessions.current(sessionToken(cookie)),
        }
      : undefined,
    authorizeLabCreation: (user, classId) =>
      requireClassTa(store, user, classId),
  });
  await app.init();
  if (identity) app.getHttpServer().once("close", () => identity.close());
  return app;
}
