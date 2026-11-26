import { Module, type DynamicModule } from "@nestjs/common";

import {
  LAB_REPOSITORY,
  type LabRepositoryBinding,
} from "../labs/labs.module.js";
import type { SubmissionRepository } from "./application/submission-repository.port.js";
import { SubmissionWorkflowService } from "./application/submission-workflow.service.js";
import { SubmissionController } from "./presentation/submission.controller.js";

@Module({ controllers: [SubmissionController] })
export class SubmissionsModule {
  static register(
    labsModule: DynamicModule,
    queue: SubmissionRepository,
    now: () => Date,
  ): DynamicModule {
    return {
      module: SubmissionsModule,
      imports: [labsModule],
      providers: [
        {
          provide: SubmissionWorkflowService,
          inject: [LAB_REPOSITORY],
          useFactory: ({ repository }: LabRepositoryBinding) =>
            new SubmissionWorkflowService(repository, queue, now),
        },
      ],
    };
  }
}
