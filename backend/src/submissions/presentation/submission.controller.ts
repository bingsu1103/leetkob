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

import { SubmissionWorkflowService } from "../application/submission-workflow.service.js";
import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";

function readSource(body: unknown): string | undefined {
  if (
    typeof body !== "object" ||
    body === null ||
    Object.keys(body).length !== 1 ||
    !("source" in body)
  ) {
    return undefined;
  }
  return typeof body.source === "string" ? body.source : undefined;
}

@Controller()
export class SubmissionController {
  constructor(
    @Inject(SubmissionWorkflowService)
    private readonly service: SubmissionWorkflowService,
  ) {}

  @Post("labs/:labId/submissions")
  @HttpCode(202)
  submit(
    @Param("labId") labId: string,
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Response,
  ) {
    const id = this.service.submit(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      request.headers["idempotency-key"],
      readSource(body),
    );
    reply.header("Location", `/submissions/${id}`);
    return { id, status: "queued" };
  }

  @Get("submissions/:submissionId")
  @Header("Cache-Control", "no-store")
  read(@Param("submissionId") submissionId: string, @Req() request: Request) {
    return this.service.read(
      parseDevelopmentBearerToken(request.headers.authorization),
      submissionId,
    );
  }
}
