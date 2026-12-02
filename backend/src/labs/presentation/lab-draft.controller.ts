import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { LabDraftService } from "../application/lab-draft.service.js";

const user = (request: Request) =>
  parseDevelopmentBearerToken(request.headers.authorization);

@Controller()
export class LabDraftController {
  constructor(
    @Inject(LabDraftService) private readonly drafts: LabDraftService,
  ) {}

  @Get("classes/:classId/labs")
  @Header("Cache-Control", "no-store")
  list(
    @Req() request: Request,
    @Param("classId") classId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.drafts.list(user(request), classId, query);
  }

  @Get("me/labs")
  @Header("Cache-Control", "no-store")
  myLabs(@Req() request: Request, @Query() query: Record<string, unknown>) {
    return this.drafts.list(user(request), null, query);
  }

  @Post("classes/:classId/lab-drafts")
  @Header("Cache-Control", "no-store")
  create(
    @Req() request: Request,
    @Param("classId") classId: string,
    @Body() body: unknown,
  ) {
    return this.drafts.create(user(request), classId, body);
  }

  @Get("lab-drafts/:id")
  @Header("Cache-Control", "no-store")
  read(@Req() request: Request, @Param("id") id: string) {
    return this.drafts.authorizeDraft(user(request), id);
  }

  @Patch("lab-drafts/:id")
  @Header("Cache-Control", "no-store")
  save(
    @Req() request: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.drafts.save(user(request), id, body);
  }

  @Get("lab-drafts/:id/student-preview")
  @Header("Cache-Control", "no-store")
  preview(@Req() request: Request, @Param("id") id: string) {
    return this.drafts.preview(user(request), id);
  }

  @Post("lab-drafts/:id/open")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  open(
    @Req() request: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.drafts.open(user(request), id, body);
  }

  @Get("lab-templates")
  @Header("Cache-Control", "no-store")
  templates(
    @Req() request: Request,
    @Query("q") q: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.drafts.templates(user(request), q, cursor);
  }

  @Post("lab-templates")
  @Header("Cache-Control", "no-store")
  template(@Req() request: Request, @Body() body: unknown) {
    return this.drafts.template(user(request), body);
  }
}
