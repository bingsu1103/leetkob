import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReadSubmissionHistoryUseCase } from "../application/read-submission-history.use-case.js";

function optionalQuery(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim() || value.length > 200) {
    throw new BadRequestException();
  }
  return value;
}

@Controller()
export class SubmissionHistoryController {
  constructor(
    @Inject(ReadSubmissionHistoryUseCase)
    private readonly history: ReadSubmissionHistoryUseCase,
  ) {}

  @Get("me/submissions")
  @Header("Cache-Control", "no-store")
  list(
    @Req() request: Request,
    @Query("classId") classId: unknown,
    @Query("labId") labId: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.history.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      {
        classId: optionalQuery(classId),
        labId: optionalQuery(labId),
        cursor: optionalQuery(cursor),
      },
    );
  }

  @Get("labs/:labId/my-submissions")
  @Header("Cache-Control", "no-store")
  listForLab(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Query("cursor") cursor: unknown,
  ) {
    return this.history.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      { labId, cursor: optionalQuery(cursor) },
    );
  }
}
