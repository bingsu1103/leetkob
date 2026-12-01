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
import { ReadGradebook } from "../application/read-gradebook.use-case.js";

const user = (request: Request) =>
  parseDevelopmentBearerToken(request.headers.authorization);

@Controller()
export class GradebookController {
  constructor(@Inject(ReadGradebook) private readonly grades: ReadGradebook) {}

  @Get("me/grades")
  @Header("Cache-Control", "no-store")
  mine(
    @Req() request: Request,
    @Query("classId") classId: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.grades.mine(user(request), classId, cursor);
  }

  @Get("classes/:classId/gradebook")
  @Header("Cache-Control", "no-store")
  list(
    @Req() request: Request,
    @Param("classId") classId: string,
    @Query("labId") labId: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.grades.forClass(user(request), classId, labId, cursor);
  }

  @Get("classes/:classId/gradebook.csv")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="leetkob-gradebook.csv"')
  csv(
    @Req() request: Request,
    @Param("classId") classId: string,
    @Query("labId") labId: unknown,
  ) {
    return this.grades.csv(user(request), classId, labId);
  }
}
