import {
  Body,
  Controller,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { CreateLabUseCase } from "../application/create-lab.use-case.js";

@Controller("classes")
export class LabCreationController {
  constructor(
    @Inject(CreateLabUseCase) private readonly createLab: CreateLabUseCase,
  ) {}

  @Post(":classId/labs")
  create(
    @Param("classId") classId: string,
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Response,
  ) {
    const { id, title, deadline } = this.createLab.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      classId,
      body,
    );
    reply.header("Location", `/labs/${id}`);
    return { id, title, deadline: deadline.toISOString() };
  }
}
