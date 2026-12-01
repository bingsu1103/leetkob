import { Controller, Get, Header, Inject, Query, Req } from "@nestjs/common";
import type { Request } from "express";

import { parseDevelopmentBearerToken } from "../../shared/presentation/http/development-bearer-token.parser.js";
import { ReadCalendar } from "../application/read-calendar.use-case.js";

@Controller("me/calendar")
export class CalendarController {
  constructor(@Inject(ReadCalendar) private readonly calendar: ReadCalendar) {}

  @Get()
  @Header("Cache-Control", "no-store")
  read(
    @Req() request: Request,
    @Query("from") from: unknown,
    @Query("to") to: unknown,
    @Query("classId") classId: unknown,
  ) {
    return this.calendar.execute(
      parseDevelopmentBearerToken(request.headers.authorization),
      from,
      to,
      classId,
    );
  }
}
