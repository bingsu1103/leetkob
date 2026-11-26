import {
  BadRequestException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";

import { ProblemDetailsFilter } from "./problems/problem-details.filter.js";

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

export function configureHttpServer(
  app: NestExpressApplication,
  staticRoot: string | undefined,
): void {
  app.disable("x-powered-by");
  app.disable("etag");
  app.enable("case sensitive routing");
  app.enable("strict routing");
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.use(checkBodyType);
  app.useBodyParser("json", { limit: 400 * 1024, strict: false });
  app.useBodyParser("text", { limit: 400 * 1024 });
  app.useBodyParser("urlencoded", { limit: 400 * 1024, extended: false });
  if (staticRoot !== undefined) {
    app.useStaticAssets(staticRoot);
  }
}
