import { Module, type DynamicModule } from "@nestjs/common";

import { LabPreflightService } from "../judging/application/judge-preflight.use-case.js";
import { CreateLabUseCase } from "./application/create-lab.use-case.js";
import type { LabRepository } from "./application/lab-repository.port.js";
import { PublishLabUseCase } from "./application/publish-lab.use-case.js";
import { ReadLabUseCase } from "./application/read-lab.use-case.js";
import { LabDraftService } from "./application/lab-draft.service.js";
import { RubricRevisionService } from "./application/revise-lab-rubric.use-case.js";
import { LabPublicationController } from "./presentation/lab-publication.controller.js";
import { LabCreationController } from "./presentation/lab-creation.controller.js";
import { LabDefinitionController } from "./presentation/lab-definition.controller.js";
import { LabDraftController } from "./presentation/lab-draft.controller.js";
import { LabPreflightController } from "./presentation/lab-preflight.controller.js";
import { LabRubricController } from "./presentation/lab-rubric.controller.js";
import type { ReviewRepository } from "../reviews/application/review-repository.port.js";

export const LAB_REPOSITORY = Symbol("LabRepository");

export interface LabRepositoryBinding {
  repository: LabRepository;
}

@Module({ controllers: [LabPublicationController, LabDefinitionController] })
export class LabsModule {
  static register(
    repository: LabRepository,
    now: () => Date,
    reviews?: Pick<ReviewRepository, "countPending">,
    drafts?: LabDraftService,
    preflight?: LabPreflightService,
    rubric?: RubricRevisionService,
  ): DynamicModule {
    // The caller owns the repository and any lifecycle hooks it implements.
    const binding: LabRepositoryBinding = { repository };
    const create = repository.create?.bind(repository);
    return {
      module: LabsModule,
      controllers: [
        ...(create ? [LabCreationController] : []),
        ...(drafts ? [LabDraftController] : []),
        ...(preflight ? [LabPreflightController] : []),
        ...(rubric ? [LabRubricController] : []),
      ],
      providers: [
        { provide: LAB_REPOSITORY, useValue: binding },
        {
          provide: PublishLabUseCase,
          inject: [LAB_REPOSITORY],
          useFactory: ({ repository }: LabRepositoryBinding) =>
            new PublishLabUseCase(repository, now, reviews),
        },
        { provide: ReadLabUseCase, useValue: new ReadLabUseCase(repository) },
        ...(drafts ? [{ provide: LabDraftService, useValue: drafts }] : []),
        ...(preflight
          ? [{ provide: LabPreflightService, useValue: preflight }]
          : []),
        ...(rubric
          ? [{ provide: RubricRevisionService, useValue: rubric }]
          : []),
        ...(create
          ? [
              {
                provide: CreateLabUseCase,
                useValue: new CreateLabUseCase(repository, create, now),
              },
            ]
          : []),
      ],
      exports: [LAB_REPOSITORY],
    };
  }
}
