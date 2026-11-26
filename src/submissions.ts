import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { authenticate } from "./auth.js";
import type { AuthenticatedUser, Store } from "./domain.js";
import { requestPath, sendProblem } from "./problem.js";
import type { SubmissionQueue } from "./submission-queue.js";

function requireStudent(
  request: FastifyRequest,
  reply: FastifyReply,
): AuthenticatedUser | null {
  const user = authenticate(request.headers.authorization);
  const instance = requestPath(request.url);
  if (user === null) {
    sendProblem(
      reply,
      401,
      "authentication-required",
      "Authentication required",
      "Supply a valid bearer token.",
      instance,
    );
    return null;
  }
  if (user.role !== "student") {
    sendProblem(
      reply,
      403,
      "student-role-required",
      "Student role required",
      "Only students may submit and read their results.",
      instance,
    );
    return null;
  }
  return user;
}

function readSource(body: unknown): string | undefined {
  if (
    typeof body !== "object" ||
    body === null ||
    Object.keys(body).length !== 1 ||
    !("source" in body)
  ) {
    return undefined;
  }
  const { source } = body;
  if (
    typeof source === "string" &&
    source.trim() !== "" &&
    Buffer.byteLength(source) <= 64 * 1024
  ) {
    return source;
  }
  return undefined;
}

export function registerSubmissions(
  app: FastifyInstance,
  store: Store,
  queue: SubmissionQueue,
  now: () => Date,
): void {
  app.post<{ Params: { labId: string } }>(
    "/labs/:labId/submissions",
    { bodyLimit: 400 * 1024 },
    (request, reply) => {
      const student = requireStudent(request, reply);
      if (student === null) return;

      const instance = requestPath(request.url);
      const lab = store.labs.get(request.params.labId);
      if (
        lab === undefined ||
        !store.studentClassIds.get(student.id)?.has(lab.classId)
      ) {
        return sendProblem(
          reply,
          404,
          "lab-not-found",
          "Lab not found",
          "No lab visible to this student has that identifier.",
          instance,
        );
      }

      const key = request.headers["idempotency-key"];
      const source = readSource(request.body);
      if (
        typeof key !== "string" ||
        !/^[a-zA-Z0-9._-]{1,128}$/.test(key) ||
        source === undefined
      ) {
        return sendProblem(
          reply,
          400,
          "invalid-submission",
          "Invalid submission",
          "Provide an Idempotency-Key and a nonempty C++ source of at most 64 KiB.",
          instance,
        );
      }

      let receipt = queue.findRequest(lab.id, student.id, key, source);
      if (receipt === undefined) {
        if (lab.publishedAt !== null || now() >= lab.deadline) {
          return sendProblem(
            reply,
            409,
            "submissions-closed",
            "Submissions closed",
            "This lab no longer accepts new submissions.",
            instance,
          );
        }
        if (!lab.tests?.length) {
          return sendProblem(
            reply,
            409,
            "judging-unavailable",
            "Judging unavailable",
            "The lab has no judging tests.",
            instance,
          );
        }
        receipt = queue.enqueue(lab.id, student.id, key, source, lab.tests);
      }
      if (!receipt.matches) {
        return sendProblem(
          reply,
          409,
          "idempotency-conflict",
          "Idempotency conflict",
          "The key was already used for a different submission.",
          instance,
        );
      }

      return reply
        .code(202)
        .header("Location", `/submissions/${receipt.id}`)
        .send({
          id: receipt.id,
          status: "queued",
        });
    },
  );

  app.get<{ Params: { submissionId: string } }>(
    "/submissions/:submissionId",
    (request, reply) => {
      const student = requireStudent(request, reply);
      if (student === null) return;

      const submission = queue.read(request.params.submissionId, student.id);
      const lab = submission && store.labs.get(submission.labId);
      if (
        submission === undefined ||
        lab === undefined ||
        !store.studentClassIds.get(student.id)?.has(lab.classId)
      ) {
        return sendProblem(
          reply,
          404,
          "submission-not-found",
          "Submission not found",
          "No submission visible to this student has that identifier.",
          requestPath(request.url),
        );
      }

      const { id, status } = submission;
      return submission.status === "judged"
        ? { id, status, result: submission.result }
        : { id, status };
    },
  );
}
