import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { RubricRevisionService } from "../application/revise-lab-rubric.use-case.js";

@Controller("labs/:labId")
export class LabRubricController {
  constructor(
    @Inject(RubricRevisionService)
    private readonly service: RubricRevisionService,
  ) {}

  @Get("rubric-revisions")
  @Header("Cache-Control", "no-store")
  history(@Req() request: Request, @Param("labId") labId: string) {
    return this.service.history(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
    );
  }

  @Patch("rubric")
  @Header("Cache-Control", "no-store")
  revise(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Body() body: unknown,
  ) {
    return this.service.revise(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      body,
    );
  }
}
