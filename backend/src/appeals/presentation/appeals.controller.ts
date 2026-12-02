import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { AppealWorkflowService } from "../application/appeal-workflow.service.js";

@Controller()
export class AppealsController {
  constructor(
    @Inject(AppealWorkflowService)
    private readonly appeals: AppealWorkflowService,
  ) {}

  @Post("submissions/:submissionId/deductions/:constraintId/appeals")
  @Header("Cache-Control", "no-store")
  file(
    @Req() request: Request,
    @Param("submissionId") submissionId: string,
    @Param("constraintId") constraintId: string,
    @Body() body: unknown,
  ) {
    return this.appeals.file(
      parseDevelopmentBearerToken(request.headers.authorization),
      submissionId,
      constraintId,
      body,
    );
  }

  @Get("me/appeals")
  @Header("Cache-Control", "no-store")
  listMine(@Req() request: Request, @Query("cursor") cursor: unknown) {
    return this.appeals.listMine(
      parseDevelopmentBearerToken(request.headers.authorization),
      cursor,
    );
  }

  @Get("classes/:classId/appeals")
  @Header("Cache-Control", "no-store")
  listClass(
    @Req() request: Request,
    @Param("classId") classId: string,
    @Query("cursor") cursor: unknown,
  ) {
    return this.appeals.listClass(
      parseDevelopmentBearerToken(request.headers.authorization),
      classId,
      cursor,
    );
  }

  @Get("appeals/:appealId")
  @Header("Cache-Control", "no-store")
  get(@Req() request: Request, @Param("appealId") appealId: string) {
    return this.appeals.get(
      parseDevelopmentBearerToken(request.headers.authorization),
      appealId,
    );
  }

  @Put("appeals/:appealId/decision")
  @Header("Cache-Control", "no-store")
  resolve(
    @Req() request: Request,
    @Param("appealId") appealId: string,
    @Body() body: unknown,
  ) {
    return this.appeals.resolve(
      parseDevelopmentBearerToken(request.headers.authorization),
      appealId,
      body,
    );
  }
}
