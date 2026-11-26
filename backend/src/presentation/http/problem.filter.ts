import { STATUS_CODES } from "node:http";
import {
  Catch,
  HttpException,
  Logger,
  NotFoundException,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { ApplicationError } from "../../application/application-error.js";
import { applicationProblem } from "./application-problems.js";
import { problem, requestPath } from "./problem.js";

function sendHttpProblem(
  error: unknown,
  request: Request,
  reply: Response,
): void {
  const instance = requestPath(request.url);

  if (error instanceof ApplicationError) {
    const response = applicationProblem(error, instance);
    reply
      .status(response.status)
      .type("application/problem+json")
      .json(response);
    return;
  }

  if (error instanceof NotFoundException) {
    reply
      .status(404)
      .type("application/problem+json")
      .json(
        problem(
          "route-not-found",
          "Route not found",
          404,
          "No route matches this request.",
          instance,
        ),
      );
    return;
  }

  const status =
    error instanceof HttpException
      ? error.getStatus()
      : error instanceof Error &&
          "statusCode" in error &&
          typeof error.statusCode === "number"
        ? error.statusCode
        : 500;

  if (status >= 500) {
    Logger.error("Request failed", "HTTP");
    reply
      .status(500)
      .type("application/problem+json")
      .json(
        problem(
          "internal-error",
          "Internal server error",
          500,
          "The server could not complete the request.",
          instance,
        ),
      );
    return;
  }
  reply
    .status(status)
    .type("application/problem+json")
    .json(
      problem(
        "invalid-http-request",
        STATUS_CODES[status] ?? "Invalid request",
        status,
        "The server could not read the request.",
        instance,
      ),
    );
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    sendHttpProblem(
      error,
      http.getRequest<Request>(),
      http.getResponse<Response>(),
    );
  }
}
