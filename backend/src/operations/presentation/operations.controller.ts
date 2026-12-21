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
import {
  ReadOperations,
  type OperationsReader,
} from "../application/read-operations.use-case.js";

// In production the signature was verified before this point.
function user(request: Request): OperationsReader | null {
  const { authorization } = request.headers;
  const viewer = /^Bearer viewer:([!-~]+)$/.exec(authorization ?? "")?.[1];
  return viewer
    ? { id: viewer, role: "viewer" }
    : parseDevelopmentBearerToken(authorization);
}

@Controller("ops")
export class OperationsController {
  constructor(
    @Inject(ReadOperations) private readonly operations: ReadOperations,
  ) {}

  @Get("overview")
  @Header("Cache-Control", "no-store")
  overview(@Req() request: Request) {
    return this.operations.overview(user(request));
  }

  @Get("alerts")
  @Header("Cache-Control", "no-store")
  alerts(@Req() request: Request) {
    return this.operations.alerts(user(request));
  }

  @Get("metrics")
  @Header("Cache-Control", "no-store")
  metrics(
    @Req() request: Request,
    @Query("from") from: unknown,
    @Query("to") to: unknown,
  ) {
    return this.operations.metrics(user(request), { from, to });
  }

  @Get("labs/:labId/budget")
  @Header("Cache-Control", "no-store")
  budget(@Req() request: Request, @Param("labId") labId: string) {
    return this.operations.budget(user(request), labId);
  }

  @Get("events")
  @Header("Cache-Control", "no-store")
  events(@Req() request: Request, @Query("traceId") traceId: unknown) {
    return this.operations.events(user(request), traceId);
  }

  @Get("reports/:kind")
  @Header("Cache-Control", "no-store")
  reports(@Req() request: Request, @Param("kind") kind: string) {
    return this.operations.reports(user(request), kind);
  }
}
