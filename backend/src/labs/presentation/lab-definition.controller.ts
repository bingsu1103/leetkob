import { Controller, Get, Header, Inject, Param, Req } from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReadLabUseCase } from "../application/read-lab.use-case.js";

@Controller("labs")
export class LabDefinitionController {
  constructor(
    @Inject(ReadLabUseCase) private readonly readLab: ReadLabUseCase,
  ) {}

  @Get(":labId")
  @Header("Cache-Control", "no-store")
  read(@Param("labId") labId: string, @Req() request: Request) {
    return this.readLab.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
    );
  }
}
