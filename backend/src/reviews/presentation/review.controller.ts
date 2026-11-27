import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReviewWorkflowService } from "../application/review-workflow.service.js";

@Controller("labs/:labId/reviews")
export class ReviewController {
  constructor(
    @Inject(ReviewWorkflowService)
    private readonly workflow: ReviewWorkflowService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Req() request: Request, @Param("labId") labId: string) {
    return this.workflow.list(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
    );
  }

  @Get(":submissionId")
  @Header("Cache-Control", "no-store")
  read(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Param("submissionId") submissionId: string,
  ) {
    return this.workflow.read(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      submissionId,
    );
  }

  @Put(":submissionId/:constraintId")
  @Header("Cache-Control", "no-store")
  submit(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Param("submissionId") submissionId: string,
    @Param("constraintId") constraintId: string,
    @Body() body: unknown,
  ) {
    return this.workflow.submit(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      submissionId,
      constraintId,
      body,
    );
  }
}
