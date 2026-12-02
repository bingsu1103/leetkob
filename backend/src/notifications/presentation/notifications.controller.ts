import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReadNotifications } from "../application/read-notifications.use-case.js";

@Controller("me/notifications")
export class NotificationsController {
  constructor(
    @Inject(ReadNotifications)
    private readonly notifications: ReadNotifications,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @Req() request: Request,
    @Query("cursor") cursor: unknown,
    @Query("unread") unread: unknown,
  ) {
    return this.notifications.list(
      parseDevelopmentBearerToken(request.headers.authorization),
      cursor,
      unread,
    );
  }

  @Put(":id/read")
  @Header("Cache-Control", "no-store")
  markRead(@Req() request: Request, @Param("id") id: string) {
    return this.notifications.markRead(
      parseDevelopmentBearerToken(request.headers.authorization),
      id,
    );
  }
}
