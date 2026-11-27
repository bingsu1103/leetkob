import { Controller, Get, Header, Inject, Param, Req } from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { SubmissionWorkflowService } from "../application/submission-workflow.service.js";

@Controller("submissions")
export class PublishedGradeController {
  constructor(
    @Inject(SubmissionWorkflowService)
    private readonly service: SubmissionWorkflowService,
  ) {}

  @Get(":submissionId/grade")
  @Header("Cache-Control", "no-store")
  read(@Param("submissionId") submissionId: string, @Req() request: Request) {
    return this.service.readGrade(
      parseDevelopmentBearerToken(request.headers.authorization),
      submissionId,
    );
  }
}
