import { STATUS_CODES } from "node:http";
import Fastify, { type FastifyInstance } from "fastify";

import { authenticate } from "./auth.js";
import type { Lab, PublishLabResponse, Store } from "./domain.js";
import { problem, requestPath, sendProblem } from "./problem.js";
import type { SubmissionQueue } from "./submission-queue.js";
import { registerSubmissions } from "./submissions.js";

interface PublishParams {
  labId: string;
}

export interface AppOptions {
  store: Store;
  now?: () => Date;
  logger?: boolean;
  queue?: SubmissionQueue;
}

function publishedResponse(lab: Lab): PublishLabResponse {
  if (lab.publishedAt === null || lab.publishedBy === null) {
    throw new Error("Published lab is missing audit fields");
  }

  return {
    labId: lab.id,
    status: "published",
    publishedAt: lab.publishedAt.toISOString(),
    publishedBy: lab.publishedBy,
  };
}

export function buildApp(options: AppOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  const now = options.now ?? (() => new Date());

  app.get("/health", () => ({ status: "ok" }));
  app.setNotFoundHandler((request, reply) =>
    sendProblem(
      reply,
      404,
      "route-not-found",
      "Route not found",
      "No route matches this request.",
      requestPath(request.url),
    ),
  );
  app.setErrorHandler((error, request, reply) => {
    const status =
      error instanceof Error &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    if (status >= 500) {
      request.log.error("Request failed");
      return sendProblem(
        reply,
        500,
        "internal-error",
        "Internal server error",
        "The server could not complete the request.",
        requestPath(request.url),
      );
    }
    return sendProblem(
      reply,
      status,
      "invalid-http-request",
      STATUS_CODES[status] ?? "Invalid request",
      "The server could not read the request.",
      requestPath(request.url),
    );
  });
  if (options.queue !== undefined) {
    registerSubmissions(app, options.store, options.queue, now);
  }

  app.post<{ Params: PublishParams }>(
    "/labs/:labId/publish",
    async (request, reply) => {
      const instance = requestPath(request.url);
      const user = authenticate(request.headers.authorization);
      if (user === null) {
        return sendProblem(
          reply,
          401,
          "authentication-required",
          "Authentication required",
          "Supply a valid bearer token.",
          instance,
        );
      }

      if (user.role !== "ta") {
        return sendProblem(
          reply,
          403,
          "ta-role-required",
          "TA role required",
          "Only a teaching assistant may publish a lab.",
          instance,
        );
      }

      const lab = options.store.labs.get(request.params.labId);
      const ownsClass =
        lab !== undefined &&
        options.store.taClassIds.get(user.id)?.has(lab.classId);
      if (lab === undefined || ownsClass !== true) {
        return sendProblem(
          reply,
          404,
          "lab-not-found",
          "Lab not found",
          "No lab visible to this teaching assistant has that identifier.",
          instance,
        );
      }

      if (lab.publishedAt !== null) {
        return reply.code(200).send(publishedResponse(lab));
      }

      const currentTime = now();
      if (currentTime < lab.deadline) {
        return sendProblem(
          reply,
          409,
          "submission-deadline-not-reached",
          "Submission deadline not reached",
          "The whole lab can be published only after its submission deadline.",
          instance,
        );
      }

      if (lab.pendingReviewCount > 0) {
        return reply
          .code(409)
          .type("application/problem+json")
          .send({
            ...problem(
              "reviews-pending",
              "Reviews pending",
              409,
              "Every queued violation, unsure verdict, and sampled pass needs a TA decision.",
              instance,
            ),
            pendingReviewCount: lab.pendingReviewCount,
          });
      }

      lab.publishedAt = currentTime;
      lab.publishedBy = user.id;

      return reply.code(200).send(publishedResponse(lab));
    },
  );

  return app;
}
