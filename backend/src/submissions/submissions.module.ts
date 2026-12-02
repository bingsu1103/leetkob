import { Module, type DynamicModule } from "@nestjs/common";
import type { GradeRepository } from "../grades/application/grade-repository.port.js";

import {
  LAB_REPOSITORY,
  type LabRepositoryBinding,
} from "../labs/labs.module.js";
import type { ReviewRepository } from "../reviews/application/review-repository.port.js";
import type { SubmissionRepository } from "./application/submission-repository.port.js";
import {
  ReadSubmissionHistoryUseCase,
  type SubmissionHistoryRepository,
} from "./application/read-submission-history.use-case.js";
import { SubmissionWorkflowService } from "./application/submission-workflow.service.js";
import { PublishedGradeController } from "./presentation/published-grade.controller.js";
import { SubmissionController } from "./presentation/submission.controller.js";
import { SubmissionHistoryController } from "./presentation/submission-history.controller.js";

@Module({ controllers: [SubmissionController] })
export class SubmissionsModule {
  static register(
    labsModule: DynamicModule,
    queue: SubmissionRepository,
    now: () => Date,
    reviews?: Pick<ReviewRepository, "listConfirmedDeductions">,
    grades?: Pick<GradeRepository, "read">,
    history?: SubmissionHistoryRepository,
  ): DynamicModule {
    return {
      module: SubmissionsModule,
      imports: [labsModule],
      controllers: [
        ...(reviews || grades ? [PublishedGradeController] : []),
        ...(history ? [SubmissionHistoryController] : []),
      ],
      providers: [
        {
          provide: SubmissionWorkflowService,
          inject: [LAB_REPOSITORY],
          useFactory: ({ repository }: LabRepositoryBinding) =>
            new SubmissionWorkflowService(
              repository,
              queue,
              now,
              reviews,
              grades,
            ),
        },
        ...(history
          ? [
              {
                provide: ReadSubmissionHistoryUseCase,
                inject: [LAB_REPOSITORY],
                useFactory: ({ repository }: LabRepositoryBinding) =>
                  new ReadSubmissionHistoryUseCase(repository, history),
              },
            ]
          : []),
      ],
    };
  }
}
