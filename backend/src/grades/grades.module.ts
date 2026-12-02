import { Module, type DynamicModule } from "@nestjs/common";
import { ReadGradebook } from "./application/read-gradebook.use-case.js";
import { ReadPublicationReadiness } from "./application/read-publication-readiness.use-case.js";
import { GradebookController } from "./presentation/gradebook.controller.js";
import { PublicationReadinessController } from "./presentation/publication-readiness.controller.js";

@Module({ controllers: [GradebookController, PublicationReadinessController] })
export class GradesModule {
  static register(
    book: ReadGradebook,
    readiness: ReadPublicationReadiness,
  ): DynamicModule {
    return {
      module: GradesModule,
      providers: [
        { provide: ReadGradebook, useValue: book },
        { provide: ReadPublicationReadiness, useValue: readiness },
      ],
    };
  }
}
