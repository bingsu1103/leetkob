import { Module, type DynamicModule } from "@nestjs/common";
import { ReadOperations } from "./application/read-operations.use-case.js";
import { OperationsController } from "./presentation/operations.controller.js";

@Module({ controllers: [OperationsController] })
export class OperationsModule {
  static register(operations: ReadOperations): DynamicModule {
    return {
      module: OperationsModule,
      providers: [{ provide: ReadOperations, useValue: operations }],
    };
  }
}
