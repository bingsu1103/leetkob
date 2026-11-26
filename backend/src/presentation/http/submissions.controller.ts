import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { SubmissionsService } from "../../application/submissions.service.js";
import { authenticate } from "./auth.js";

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
export class SubmissionsController {
  constructor(
    @Inject(SubmissionsService) private readonly service: SubmissionsService,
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
      authenticate(request.headers.authorization),
      labId,
      request.headers["idempotency-key"],
      readSource(body),
    );
    reply.header("Location", `/submissions/${id}`);
    return { id, status: "queued" };
  }

  @Get("submissions/:submissionId")
  read(@Param("submissionId") submissionId: string, @Req() request: Request) {
    return this.service.read(
      authenticate(request.headers.authorization),
      submissionId,
    );
  }
}
