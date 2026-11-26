import { Controller, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";

import { PublishLabService } from "../../application/publish-lab.service.js";
import { authenticate } from "./auth.js";

@Controller("labs")
export class PublishController {
  constructor(
    @Inject(PublishLabService) private readonly service: PublishLabService,
  ) {}

  @Post(":labId/publish")
  @HttpCode(200)
  publish(@Param("labId") labId: string, @Req() request: Request) {
    const result = this.service.publish(
      authenticate(request.headers.authorization),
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
