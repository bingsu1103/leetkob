import { Controller, Get, Header, Inject, Param, Req } from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReadProgressUseCase } from "../application/read-progress.use-case.js";

@Controller()
export class ProgressController {
  constructor(
    @Inject(ReadProgressUseCase) private readonly progress: ReadProgressUseCase,
  ) {}

  @Get("me/progress")
  @Header("Cache-Control", "no-store")
  mine(@Req() request: Request) {
    return this.progress.mine(
      parseDevelopmentBearerToken(request.headers.authorization),
    );
  }

  @Get("classes/:id/progress")
  @Header("Cache-Control", "no-store")
  ofClass(@Req() request: Request, @Param("id") classId: string) {
    return this.progress.ofClass(
      parseDevelopmentBearerToken(request.headers.authorization),
      classId,
    );
  }
}
