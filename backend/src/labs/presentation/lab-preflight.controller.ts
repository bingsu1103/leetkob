import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { LabPreflightService } from "../../judging/application/judge-preflight.use-case.js";
import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";

@Controller("lab-drafts/:draftId/preflight-runs")
export class LabPreflightController {
  constructor(
    @Inject(LabPreflightService) private readonly service: LabPreflightService,
  ) {}

  @Post()
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  submit(
    @Param("draftId") draftId: string,
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Response,
  ) {
    const receipt = this.service.submit(
      parseDevelopmentBearerToken(request.headers.authorization),
      draftId,
      request.headers["idempotency-key"],
      body,
    );
    reply.header(
      "Location",
      `/lab-drafts/${encodeURIComponent(draftId)}/preflight-runs/${receipt.id}`,
    );
    return receipt;
  }

  @Get(":runId")
  @Header("Cache-Control", "no-store")
  read(
    @Param("draftId") draftId: string,
    @Param("runId") runId: string,
    @Req() request: Request,
  ) {
    return this.service.read(
      parseDevelopmentBearerToken(request.headers.authorization),
      draftId,
      runId,
    );
  }
}
