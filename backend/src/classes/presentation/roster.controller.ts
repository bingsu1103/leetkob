import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { RosterImport } from "../application/roster-import.use-case.js";

@Controller("classes/:classId/roster-imports")
export class RosterController {
  constructor(@Inject(RosterImport) private readonly imports: RosterImport) {}

  @Post("preview")
  @Header("Cache-Control", "no-store")
  preview(
    @Req() request: Request,
    @Param("classId") id: string,
    @Body() body: unknown,
  ) {
    return this.imports.preview(
      parseDevelopmentBearerToken(request.headers.authorization),
      id,
      body,
    );
  }

  @Post(":previewId/commit")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  commit(
    @Req() request: Request,
    @Param("classId") id: string,
    @Param("previewId") previewId: string,
  ) {
    return this.imports.commit(
      parseDevelopmentBearerToken(request.headers.authorization),
      id,
      previewId,
    );
  }
}
