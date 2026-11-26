import { Module, type DynamicModule } from "@nestjs/common";

import type { LabRepository } from "./application/lab-repository.port.js";
import { PublishLabUseCase } from "./application/publish-lab.use-case.js";
import { LabPublicationController } from "./presentation/lab-publication.controller.js";

export const LAB_REPOSITORY = Symbol("LabRepository");

export interface LabRepositoryBinding {
  repository: LabRepository;
}

@Module({ controllers: [LabPublicationController] })
export class LabsModule {
  static register(repository: LabRepository, now: () => Date): DynamicModule {
    // The caller owns the repository and any lifecycle hooks it implements.
    const binding: LabRepositoryBinding = { repository };
    return {
      module: LabsModule,
      providers: [
        { provide: LAB_REPOSITORY, useValue: binding },
        {
          provide: PublishLabUseCase,
          inject: [LAB_REPOSITORY],
          useFactory: ({ repository }: LabRepositoryBinding) =>
            new PublishLabUseCase(repository, now),
        },
      ],
      exports: [LAB_REPOSITORY],
    };
  }
}
