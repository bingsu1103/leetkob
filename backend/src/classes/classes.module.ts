import { Module, type DynamicModule } from "@nestjs/common";

import type { ClassRepository } from "./application/class-repository.port.js";
import { ClassManagementService } from "./application/class-management.service.js";
import { RosterImport } from "./application/roster-import.use-case.js";
import {
  AdminClassesController,
  ClassesController,
} from "./presentation/classes.controller.js";
import { RosterController } from "./presentation/roster.controller.js";

@Module({
  controllers: [ClassesController, AdminClassesController, RosterController],
})
export class ClassesModule {
  static register(repository: ClassRepository, now: () => Date): DynamicModule {
    const classes = new ClassManagementService(repository, now);
    return {
      module: ClassesModule,
      providers: [
        { provide: ClassManagementService, useValue: classes },
        {
          provide: RosterImport,
          useValue: new RosterImport(classes, repository, now),
        },
      ],
    };
  }
}
