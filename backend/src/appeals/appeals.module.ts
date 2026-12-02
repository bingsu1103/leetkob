import { Module, type DynamicModule } from "@nestjs/common";

import type { AppealRepository } from "./application/appeal-repository.port.js";
import { AppealWorkflowService } from "./application/appeal-workflow.service.js";
import { AppealsController } from "./presentation/appeals.controller.js";

@Module({ controllers: [AppealsController] })
export class AppealsModule {
  static register(
    repository: AppealRepository,
    now: () => Date,
  ): DynamicModule {
    return {
      module: AppealsModule,
      providers: [
        {
          provide: AppealWorkflowService,
          useValue: new AppealWorkflowService(repository, now),
        },
      ],
    };
  }
}
