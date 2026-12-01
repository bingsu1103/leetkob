import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ClassManagementService } from "../application/class-management.service.js";

function user(request: Request) {
  return parseDevelopmentBearerToken(request.headers.authorization);
}

@Controller("classes")
export class ClassesController {
  constructor(
    @Inject(ClassManagementService)
    private readonly classes: ClassManagementService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @Req() request: Request,
    @Query("termId") termId: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return this.classes.list(user(request), termId, cursor);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  read(@Req() request: Request, @Param("id") id: string) {
    return this.classes.read(user(request), id);
  }

  @Get(":id/members")
  @Header("Cache-Control", "no-store")
  members(
    @Req() request: Request,
    @Param("id") id: string,
    @Query("cursor") cursor: unknown,
  ) {
    return this.classes.members(user(request), id, cursor);
  }

  @Put(":id/students/:accountId")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  addStudent(
    @Req() request: Request,
    @Param("id") id: string,
    @Param("accountId") accountId: string,
  ) {
    this.classes.changeMember(user(request), id, accountId, "student", true);
  }

  @Delete(":id/students/:accountId")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  removeStudent(
    @Req() request: Request,
    @Param("id") id: string,
    @Param("accountId") accountId: string,
  ) {
    this.classes.changeMember(user(request), id, accountId, "student", false);
  }
}

@Controller("admin")
export class AdminClassesController {
  constructor(
    @Inject(ClassManagementService)
    private readonly classes: ClassManagementService,
  ) {}

  @Get("terms")
  @Header("Cache-Control", "no-store")
  terms(@Req() request: Request, @Query("cursor") cursor: unknown) {
    return this.classes.terms(user(request), cursor);
  }

  @Post("terms")
  @Header("Cache-Control", "no-store")
  createTerm(@Req() request: Request, @Body() body: unknown) {
    return this.classes.createTerm(user(request), body);
  }

  @Patch("terms/:id")
  @Header("Cache-Control", "no-store")
  updateTerm(
    @Req() request: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.classes.updateTerm(user(request), id, body);
  }

  @Post("classes")
  @Header("Cache-Control", "no-store")
  createClass(@Req() request: Request, @Body() body: unknown) {
    return this.classes.createClass(user(request), body);
  }

  @Patch("classes/:id")
  @Header("Cache-Control", "no-store")
  updateClass(
    @Req() request: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.classes.updateClass(user(request), id, body);
  }

  @Put("classes/:id/ta/:accountId")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  addTa(
    @Req() request: Request,
    @Param("id") id: string,
    @Param("accountId") accountId: string,
  ) {
    this.classes.changeMember(user(request), id, accountId, "ta", true);
  }

  @Delete("classes/:id/ta/:accountId")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  removeTa(
    @Req() request: Request,
    @Param("id") id: string,
    @Param("accountId") accountId: string,
  ) {
    this.classes.changeMember(user(request), id, accountId, "ta", false);
  }
}
