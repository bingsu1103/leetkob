import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { ApplicationError } from "../../shared/application/application.error.js";
import {
  sessionDuration,
  SessionService,
} from "../application/session.service.js";

export const SESSION_COOKIE = "leetkob_session";
export const SECURE_SESSIONS = Symbol("SecureSessions");

export function sessionToken(cookie: string | undefined): string | undefined {
  const match = cookie
    ?.split(";")
    .find((entry) => entry.trimStart().startsWith(SESSION_COOKIE + "="));
  const value = match?.trim().slice(SESSION_COOKIE.length + 1);
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

@Controller("auth")
export class SessionController {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(SECURE_SESSIONS) private readonly secure: boolean,
  ) {}

  @Post("activate")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async activate(@Req() request: Request, @Body() body: unknown) {
    await this.sessions.activate(body, request.ip ?? "loopback");
  }

  @Post("sessions")
  @Header("Cache-Control", "no-store")
  async signIn(
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { token, profile } = await this.sessions.signIn(
      body,
      request.ip ?? "loopback",
    );
    this.sessions.end(sessionToken(request.headers.cookie));
    response.cookie(SESSION_COOKIE, token, {
      ...this.cookieSettings(),
      maxAge: sessionDuration,
    });
    return profile;
  }

  @Get("session")
  @Header("Cache-Control", "no-store")
  current(@Req() request: Request) {
    const profile = this.sessions.current(sessionToken(request.headers.cookie));
    if (!profile) throw new ApplicationError("authentication-required");
    return profile;
  }

  @Delete("session")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  end(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.sessions.end(sessionToken(request.headers.cookie));
    response.clearCookie(SESSION_COOKIE, this.cookieSettings());
  }

  private cookieSettings() {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: "lax" as const,
      path: "/",
    };
  }
}
