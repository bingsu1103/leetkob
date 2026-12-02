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
  Put,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { AccountManagementService } from "../application/account-management.service.js";

@Controller("admin/accounts")
export class AccountsController {
  constructor(
    @Inject(AccountManagementService)
    private readonly accounts: AccountManagementService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Req() request: Request, @Query("cursor") cursor: unknown) {
    return this.accounts.list(
      parseDevelopmentBearerToken(request.headers.authorization),
      cursor,
    );
  }

  @Post()
  @Header("Cache-Control", "no-store")
  create(@Req() request: Request, @Body() body: unknown) {
    return this.accounts.create(
      parseDevelopmentBearerToken(request.headers.authorization),
      body,
    );
  }

  @Patch(":accountId")
  @Header("Cache-Control", "no-store")
  change(
    @Req() request: Request,
    @Param("accountId") id: string,
    @Body() body: unknown,
  ) {
    return this.accounts.change(
      parseDevelopmentBearerToken(request.headers.authorization),
      id,
      body,
    );
  }

  @Put(":accountId/legacy-identity")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  linkLegacy(
    @Req() request: Request,
    @Param("accountId") id: string,
    @Body() body: unknown,
  ) {
    this.accounts.linkLegacy(
      parseDevelopmentBearerToken(request.headers.authorization),
      id,
      body,
    );
  }

  @Post(":accountId/revoke-sessions")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  revoke(@Req() request: Request, @Param("accountId") id: string) {
    this.accounts.revoke(
      parseDevelopmentBearerToken(request.headers.authorization),
      id,
    );
  }
}
