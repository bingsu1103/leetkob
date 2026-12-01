import { Controller, Get, Header, Inject, Param, Req } from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReadPublicationReadiness } from "../application/read-publication-readiness.use-case.js";

@Controller("labs")
export class PublicationReadinessController {
  constructor(
    @Inject(ReadPublicationReadiness)
    private readonly readiness: ReadPublicationReadiness,
  ) {}

  @Get(":labId/publication-readiness")
  @Header("Cache-Control", "no-store")
  read(@Req() request: Request, @Param("labId") labId: string) {
    return this.readiness.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
    );
  }
}
