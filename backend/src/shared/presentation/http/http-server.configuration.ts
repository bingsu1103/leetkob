import {
  BadRequestException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";

import { ApplicationError } from "../../application/application.error.js";
import type { AuthenticatedUser } from "../../domain/user.model.js";
import { verifyAccessCode } from "./access-code.js";
import { parseDevelopmentBearerToken } from "./development-bearer-token.parser.js";
import { ProblemDetailsFilter } from "./problems/problem-details.filter.js";

const DEFAULT_BODY_LIMIT = 400 * 1024;
// The 24 test pairs can expand when JSON escapes their input and output.
const LAB_CREATION_BODY_LIMIT = 20 * 1024 * 1024;

function checkBodyType(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  const hasBody =
    request.headers["transfer-encoding"] !== undefined ||
    Number(request.headers["content-length"] ?? 0) > 0;
  if (
    hasBody &&
    !request.is([
      "application/json",
      "text/plain",
      "application/x-www-form-urlencoded",
    ])
  ) {
    next(new UnsupportedMediaTypeException());
    return;
  }
  if (
    !hasBody &&
    request.method === "POST" &&
    request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ===
      "application/json"
  ) {
    next(new BadRequestException());
    return;
  }
  next();
}

// Authorization and the large parser must agree on which requests this is.
function labCreationClass(request: {
  method?: string | undefined;
  url?: string | undefined;
}): string | undefined {
  return request.method === "POST"
    ? /^\/classes\/([^/]+)\/labs$/.exec(request.url?.split("?")[0] ?? "")?.[1]
    : undefined;
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

function setSecurityHeaders(
  _request: Request,
  response: Response,
  next: NextFunction,
): void {
  response.set({
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  next();
}

export interface HttpServerOptions {
  staticRoot?: string | undefined;
  accessCodeSecret?: string | undefined;
  sessionAuthentication?:
    | {
        secure: boolean;
        hasCookie: (cookie: string | undefined) => boolean;
        user: (cookie: string | undefined) => AuthenticatedUser | undefined;
      }
    | undefined;
  authorizeLabCreation: (
    user: AuthenticatedUser | null,
    classId: string,
  ) => void;
}

export function configureHttpServer(
  app: NestExpressApplication,
  {
    staticRoot,
    accessCodeSecret,
    authorizeLabCreation,
    sessionAuthentication,
  }: HttpServerOptions,
): void {
  function requireAccessCode(
    request: Request,
    _response: Response,
    next: NextFunction,
  ): void {
    if (accessCodeSecret === undefined) {
      // Unsigned identities are for local use and never valid behind a proxy.
      if (
        request.headers["x-forwarded-for"] !== undefined ||
        request.headers.forwarded !== undefined
      )
        delete request.headers.authorization;
    } else {
      const identity = verifyAccessCode(
        request.headers.authorization,
        accessCodeSecret,
      );
      if (identity === undefined) delete request.headers.authorization;
      else request.headers.authorization = identity;
    }
    next();
  }

  function readSession(
    request: Request,
    _response: Response,
    next: NextFunction,
  ): void {
    if (!sessionAuthentication) {
      next();
      return;
    }
    const cookie = request.headers.cookie;
    const requiresOrigin = sessionAuthentication.hasCookie(cookie);
    const isMutation = !["GET", "HEAD", "OPTIONS"].includes(request.method);
    const origin = request.headers.origin;
    if (
      isMutation &&
      (requiresOrigin || (origin && request.path.startsWith("/auth/")))
    ) {
      const expected = `${sessionAuthentication.secure ? "https" : "http"}://${request.get("host") ?? ""}`;
      if (origin !== expected) {
        next(new ApplicationError("invalid-origin"));
        return;
      }
    }
    if (!request.headers.authorization) {
      const user = sessionAuthentication.user(cookie);
      // Only a verified session can enter the existing HTTP identity path.
      if (user)
        request.headers.authorization = `Bearer ${user.role}:${user.id}`;
    }
    next();
  }

  // Only a TA of the class may make the server read a 20 MiB body.
  function authorizeLargeBody(
    request: Request,
    _response: Response,
    next: NextFunction,
  ): void {
    const classId = labCreationClass(request);
    try {
      if (classId !== undefined)
        authorizeLabCreation(
          parseDevelopmentBearerToken(request.headers.authorization),
          decodeURIComponent(classId),
        );
      next();
    } catch (error) {
      next(error instanceof URIError ? new BadRequestException() : error);
    }
  }

  app.disable("x-powered-by");
  app.disable("etag");
  app.enable("case sensitive routing");
  app.enable("strict routing");
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.use(setSecurityHeaders);
  app.use(requireAccessCode);
  app.use(readSession);
  app.use(authorizeLargeBody);
  app.use(checkBodyType);
  app.useBodyParser("json", {
    limit: LAB_CREATION_BODY_LIMIT,
    strict: false,
    type: (request) =>
      labCreationClass(request) !== undefined &&
      request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ===
        "application/json",
  });
  app.useBodyParser("json", { limit: DEFAULT_BODY_LIMIT, strict: false });
  app.useBodyParser("text", { limit: DEFAULT_BODY_LIMIT });
  app.useBodyParser("urlencoded", {
    limit: DEFAULT_BODY_LIMIT,
    extended: false,
  });
  if (staticRoot !== undefined) {
    app.useStaticAssets(staticRoot);
  }
}
