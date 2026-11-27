import { Module, type DynamicModule } from "@nestjs/common";

import {
  LAB_REPOSITORY,
  type LabRepositoryBinding,
} from "../labs/labs.module.js";
import type { ReviewRepository } from "./application/review-repository.port.js";
import { ReviewWorkflowService } from "./application/review-workflow.service.js";
import { ReviewController } from "./presentation/review.controller.js";

@Module({ controllers: [ReviewController] })
export class ReviewsModule {
  static register(
    labsModule: DynamicModule,
    reviews: ReviewRepository,
    now: () => Date,
  ): DynamicModule {
    return {
      module: ReviewsModule,
      imports: [labsModule],
      providers: [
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
