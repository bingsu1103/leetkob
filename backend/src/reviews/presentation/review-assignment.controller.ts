import {
  Body,
  Controller,
  Header,
  Inject,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { AssignReviewUseCase } from "../application/assign-review.use-case.js";
import { ReviewWorkflowService } from "../application/review-workflow.service.js";

@Controller("labs/:labId")
export class ReviewAssignmentController {
  constructor(
    @Inject(AssignReviewUseCase)
    private readonly assignment: AssignReviewUseCase,
    @Inject(ReviewWorkflowService)
    private readonly workflow: ReviewWorkflowService,
  ) {}

  @Put("review-assignments/:submissionId/:constraintId")
  @Header("Cache-Control", "no-store")
  assign(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Param("submissionId") submissionId: string,
    @Param("constraintId") constraintId: string,
    @Body() body: unknown,
  ) {
    return this.assignment.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      submissionId,
      constraintId,
      body,
    );
  }

  @Put("reviews/:submissionId/:constraintId/decision")
  @Header("Cache-Control", "no-store")
  decide(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Param("submissionId") submissionId: string,
    @Param("constraintId") constraintId: string,
    @Body() body: unknown,
  ) {
    return this.workflow.submitDecision(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      submissionId,
      constraintId,
      body,
    );
  }
}
