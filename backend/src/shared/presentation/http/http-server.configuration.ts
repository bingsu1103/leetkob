import { randomUUID } from "node:crypto";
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
    ? /^\/classes\/([^/]+)\/(?:labs|lab-drafts)$/.exec(
        request.url?.split("?")[0] ?? "",
      )?.[1]
    : undefined;
}

function draftUpload(request: {
  method?: string | undefined;
  url?: string | undefined;
}) {
  const path = request.url?.split("?")[0] ?? "";
  if (request.method === "PATCH")
    return /^\/lab-drafts\/([^/]+)$/.exec(path)?.[1];
  if (request.method === "POST")
    return /^\/lab-drafts\/([^/]+)\/preflight-runs$/.exec(path)?.[1];
  return undefined;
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

export interface CompletedRequest {
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
}

// The matched pattern, never the raw path, which can name a person or lab.
function routePattern(request: Request): string {
  const route: unknown = request.route;
  return typeof route === "object" &&
    route !== null &&
    "path" in route &&
    typeof route.path === "string"
    ? route.path
    : "unmatched";
}

export interface HttpServerOptions {
  observeRequest?: ((request: CompletedRequest) => void) | undefined;
  staticRoot?: string | undefined;
  accessCodeSecret?: string | undefined;
  logReceipt?:
    | ((traceId: string, requestId: string, durationMs: number) => void)
    | undefined;
  sessionAuthentication?:
    | {
        secure: boolean;
        hasCookie: (cookie: string | undefined) => boolean;
        account: (
          cookie: string | undefined,
        ) => { accountId: string; user: AuthenticatedUser } | undefined;
      }
    | undefined;
  authorizeLabCreation: (
    user: AuthenticatedUser | null,
    classId: string,
  ) => void;
  authorizeDraft?:
    | ((user: AuthenticatedUser | null, id: string) => unknown)
    | undefined;
}

export function configureHttpServer(
  app: NestExpressApplication,
  {
    staticRoot,
    accessCodeSecret,
    authorizeLabCreation,
    authorizeDraft,
    logReceipt,
    observeRequest,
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
    const expectedAccount = request.headers["x-leetkob-account"];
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
    if (expectedAccount !== undefined || !request.headers.authorization) {
      const account = sessionAuthentication.account(cookie);
      if (
        expectedAccount !== undefined &&
        account?.accountId !== expectedAccount
      ) {
        next(new ApplicationError("authentication-required"));
        return;
      }
      // Only a verified session can enter the existing HTTP identity path.
      if (account) {
        const { user } = account;
        request.headers.authorization = `Bearer ${user.role}:${user.id}`;
      }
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
    const draftId = draftUpload(request);
    try {
      if (classId !== undefined)
        authorizeLabCreation(
          parseDevelopmentBearerToken(request.headers.authorization),
          decodeURIComponent(classId),
        );
      if (draftId !== undefined && authorizeDraft)
        authorizeDraft(
          parseDevelopmentBearerToken(request.headers.authorization),
          decodeURIComponent(draftId),
        );
      next();
    } catch (error) {
      next(error instanceof URIError ? new BadRequestException() : error);
    }
  }

  // Only the reverse proxy on this host can reach the API. Without this every
  // visitor shares the proxy's address and one sign-in limit.
  app.set("trust proxy", "loopback");
  app.disable("x-powered-by");
  app.disable("etag");
  app.enable("case sensitive routing");
  app.enable("strict routing");
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.use(setSecurityHeaders);
  if (logReceipt || observeRequest) {
    app.use((request: Request, response: Response, next: NextFunction) => {
      const requestId = randomUUID();
      const started = Date.now();
      response.setHeader("X-Request-ID", requestId);
      if (observeRequest)
        response.once("finish", () =>
          observeRequest({
            requestId,
            method: request.method,
            route: routePattern(request),
            status: response.statusCode,
            durationMs: Math.max(0, Date.now() - started),
          }),
        );
      // "close" also fires when the client leaves after the job was accepted.
      if (logReceipt && request.method === "POST")
        response.once("close", () => {
          const location = response.getHeader("Location");
          if (response.statusCode !== 202 || typeof location !== "string")
            return;
          const receipt = /^\/submissions\/([a-zA-Z0-9_-]{1,128})$/.exec(
            location,
          )?.[1];
          if (!receipt) return;
          try {
            logReceipt(receipt, requestId, Math.max(0, Date.now() - started));
          } catch {
            console.error("Could not record the submission receipt event");
          }
        });
      next();
    });
  }
  app.use(requireAccessCode);
  app.use(readSession);
  app.use(authorizeLargeBody);
  app.use(checkBodyType);
  app.useBodyParser("json", {
    limit: LAB_CREATION_BODY_LIMIT,
    strict: false,
    type: (request) =>
      (labCreationClass(request) !== undefined ||
        (authorizeDraft !== undefined && draftUpload(request) !== undefined)) &&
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
