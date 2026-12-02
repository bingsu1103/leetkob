import {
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
import { ReadReviewWorklist } from "../application/read-review-worklist.use-case.js";

@Controller()
export class ReviewWorklistController {
  constructor(
    @Inject(ReadReviewWorklist) private readonly worklist: ReadReviewWorklist,
  ) {}

  @Get("me/review-tasks")
  @Header("Cache-Control", "no-store")
  tasks(
    @Req() request: Request,
    @Query("classId") classId: unknown,
    @Query("state") state: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.worklist.tasks(
      parseDevelopmentBearerToken(request.headers.authorization),
      classId,
      state,
      cursor,
    );
  }

  @Get("labs/:labId/submission-overview")
  @Header("Cache-Control", "no-store")
  overview(
    @Req() request: Request,
    @Param("labId") labId: string,
    @Query("verdict") verdict: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.worklist.overview(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
      verdict,
      cursor,
    );
  }

  @Get("me/ta-dashboard")
  @Header("Cache-Control", "no-store")
  dashboard(@Req() request: Request) {
    return this.worklist.dashboard(
      parseDevelopmentBearerToken(request.headers.authorization),
    );
  }
}
