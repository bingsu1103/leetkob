import { Module, type DynamicModule } from "@nestjs/common";

import {
  LAB_REPOSITORY,
  type LabRepositoryBinding,
} from "../labs/labs.module.js";
import type { ReviewRepository } from "./application/review-repository.port.js";
import { AssignReviewUseCase } from "./application/assign-review.use-case.js";
import { ReadReviewWorklist } from "./application/read-review-worklist.use-case.js";
import { ReviewWorkflowService } from "./application/review-workflow.service.js";
import { ReviewController } from "./presentation/review.controller.js";
import { ReviewAssignmentController } from "./presentation/review-assignment.controller.js";
import { ReviewWorklistController } from "./presentation/review-worklist.controller.js";

@Module({ controllers: [ReviewController] })
export class ReviewsModule {
  static register(
    labsModule: DynamicModule,
    reviews: ReviewRepository,
    now: () => Date,
    worklist?: ReadReviewWorklist,
  ): DynamicModule {
    return {
      module: ReviewsModule,
      imports: [labsModule],
      controllers: [
        ReviewAssignmentController,
        ...(worklist ? [ReviewWorklistController] : []),
      ],
      providers: [
        ...(worklist
          ? [{ provide: ReadReviewWorklist, useValue: worklist }]
          : []),
        {
          provide: AssignReviewUseCase,
          inject: [LAB_REPOSITORY],
          useFactory: ({ repository }: LabRepositoryBinding) =>
            new AssignReviewUseCase(repository, reviews, now),
        },
        {
          provide: ReviewWorkflowService,
          inject: [LAB_REPOSITORY],
          useFactory: ({ repository }: LabRepositoryBinding) =>
            new ReviewWorkflowService(repository, reviews, now),
        },
      ],
    };
  }
}
