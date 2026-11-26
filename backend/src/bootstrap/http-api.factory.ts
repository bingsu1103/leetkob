import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  ExpressAdapter,
  type NestExpressApplication,
} from "@nestjs/platform-express";

import type { HttpApiOptions } from "./http-api.options.js";
import { PublishLabUseCase } from "../application/labs/publish-lab.use-case.js";
import { SubmissionWorkflowService } from "../application/submissions/submission-workflow.service.js";
import { configureHttpServer } from "../presentation/http/http-server.configuration.js";
import { HealthController } from "../presentation/http/controllers/health.controller.js";
import { LabPublicationController } from "../presentation/http/controllers/lab-publication.controller.js";
import { SubmissionController } from "../presentation/http/controllers/submission.controller.js";

export async function createHttpApi(
  options: HttpApiOptions,
): Promise<NestExpressApplication> {
  const { store, queue } = options;
  const now = options.now ?? (() => new Date());

  @Module({
    controllers: [
      HealthController,
      LabPublicationController,
      ...(queue ? [SubmissionController] : []),
    ],
    providers: [
      {
        provide: PublishLabUseCase,
        useValue: new PublishLabUseCase(store, now),
      },
      ...(queue
        ? [
            {
              provide: SubmissionWorkflowService,
              useValue: new SubmissionWorkflowService(store, queue, now),
            },
          ]
        : []),
    ],
  })
  class HttpApiModule {}

  const app = await NestFactory.create(HttpApiModule, new ExpressAdapter(), {
    bodyParser: false,
    ...(options.logger ? {} : { logger: false }),
  });
  configureHttpServer(app, options.staticRoot);
  await app.init();
  return app;
}
