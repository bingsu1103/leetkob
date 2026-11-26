import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  ExpressAdapter,
  type NestExpressApplication,
} from "@nestjs/platform-express";

import type { AppOptions } from "./app-options.js";
import { PublishLabService } from "./application/publish-lab.service.js";
import { SubmissionsService } from "./application/submissions.service.js";
import { configureHttp } from "./presentation/http/configure-http.js";
import { HealthController } from "./presentation/http/health.controller.js";
import { PublishController } from "./presentation/http/publish.controller.js";
import { SubmissionsController } from "./presentation/http/submissions.controller.js";

export async function createApp(
  options: AppOptions,
): Promise<NestExpressApplication> {
  const { store, queue } = options;
  const now = options.now ?? (() => new Date());

  @Module({
    controllers: [
      HealthController,
      PublishController,
      ...(queue ? [SubmissionsController] : []),
    ],
    providers: [
      {
        provide: PublishLabService,
        useValue: new PublishLabService(store, now),
      },
      ...(queue
        ? [
            {
              provide: SubmissionsService,
              useValue: new SubmissionsService(store, queue, now),
            },
          ]
        : []),
    ],
  })
  class AppModule {}

  const app = await NestFactory.create(AppModule, new ExpressAdapter(), {
    bodyParser: false,
    ...(options.logger ? {} : { logger: false }),
  });
  configureHttp(app, options.staticRoot);
  await app.init();
  return app;
}
