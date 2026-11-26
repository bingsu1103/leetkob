import { Controller, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";

import { PublishLabUseCase } from "../application/publish-lab.use-case.js";
import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";

@Controller("labs")
export class LabPublicationController {
  constructor(
    @Inject(PublishLabUseCase) private readonly service: PublishLabUseCase,
  ) {}

  @Post(":labId/publish")
  @HttpCode(200)
  publish(@Param("labId") labId: string, @Req() request: Request) {
    const result = this.service.publish(
      parseDevelopmentBearerToken(request.headers.authorization),
      labId,
    );
    return {
      labId,
      status: "published",
      publishedAt: result.publishedAt.toISOString(),
      publishedBy: result.publishedBy,
    };
  }
}
