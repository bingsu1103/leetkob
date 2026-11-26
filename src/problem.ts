import type { FastifyReply } from "fastify";

export const PROBLEM_BASE = "https://leetkob.example/problems";

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
}

export function problem(
  slug: string,
  title: string,
  status: number,
  detail: string,
  instance: string,
): ProblemDetails {
  return {
    type: `${PROBLEM_BASE}/${slug}`,
    title,
    status,
    detail,
    instance,
  };
}
export function sendProblem(
  reply: FastifyReply,
  status: number,
  slug: string,
  title: string,
  detail: string,
  instance: string,
): FastifyReply {
  return reply
    .code(status)
    .type("application/problem+json")
    .send(problem(slug, title, status, detail, instance));
}

export function requestPath(url: string): string {
  return url.split("?", 1)[0] ?? url;
}
