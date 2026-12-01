import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { describe, expect, it } from "vitest";

import {
  createLoadReport,
  parseLoopbackOrigin,
  runSubmissionLoad,
} from "../scripts/load-submissions-report.mjs";

const metadata = {
  commit: "a".repeat(40),
  environment: { platform: "deterministic-test" },
};

function id(index: number) {
  return `00000000-0000-4000-8000-${index.toString().padStart(12, "0")}`;
}

const receipts = Array.from({ length: 80 }, (_, index) => ({
  id: id(index + 1),
  acceptMs: 80 - index,
}));
const telemetry = receipts.map((receipt, index) => ({
  id: receipt.id,
  enqueuedAt: 100,
  firstClaimAt: 101 + index,
  lastClaimAt: 101 + index,
  completedAt: 104 + index * 2,
  claims: 1,
  completions: 1,
}));
const verdicts = new Map(
  receipts.map((receipt) => [receipt.id, "AC"] as const),
);

async function withLoopbackServer(
  listener: RequestListener,
  observe: (baseUrl: string) => Promise<void>,
) {
  const server = createServer(listener);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Expected a bound loopback port");
    }
    await observe(`http://127.0.0.1:${address.port}`);
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
}

describe("submission load report", () => {
  it("uses nearest-rank p95 for separate accept, queue and judge timings", () => {
    // The 76th values in samples 1–80, 1–80, and 3–82 are 76, 76, and 78.
    expect(
      createLoadReport({
        ...metadata,
        attempted: 80,
        receipts,
        telemetry,
        verdicts,
      }),
    ).toEqual({
      ...metadata,
      attempted: 80,
      accepted: 80,
      distinctReceipts: 80,
      completed: 80,
      p95AcceptMs: 76,
      p95QueueMs: 76,
      p95JudgeMs: 78,
      retryCount: 0,
      finalVerdicts: { AC: 80 },
      passed: true,
    });
  });

  it.each([
    ["one request has no receipt", receipts.slice(1), 79],
    ["two requests share a receipt", [...receipts.slice(1), receipts[1]!], 80],
  ])("fails the report when %s", (_case, observed, accepted) => {
    expect(
      createLoadReport({
        ...metadata,
        attempted: 80,
        receipts: observed,
        telemetry,
        verdicts,
      }),
    ).toMatchObject({
      accepted,
      distinctReceipts: 79,
      completed: 79,
      passed: false,
    });
  });

  it("counts a reclaimed lease as a retry and only the committed result as a verdict", () => {
    const receipt = { id: id(1), acceptMs: 5 };
    const restartedClaim = {
      id: receipt.id,
      enqueuedAt: 100,
      firstClaimAt: 110,
      lastClaimAt: 60_110,
      completedAt: 60_131,
      claims: 2,
      completions: 1,
    };
    const report = createLoadReport({
      ...metadata,
      attempted: 1,
      receipts: [receipt],
      telemetry: [restartedClaim],
      verdicts: new Map([[receipt.id, "AC"]]),
    });
    expect(report).toMatchObject({
      p95QueueMs: 10,
      p95JudgeMs: 21,
      retryCount: 1,
      completed: 1,
      finalVerdicts: { AC: 1 },
      passed: true,
    });
  });

  it("keeps an infrastructure failure pending until a result is committed", () => {
    const receipt = { id: id(1), acceptMs: 5 };
    expect(
      createLoadReport({
        ...metadata,
        attempted: 1,
        receipts: [receipt],
        telemetry: [
          {
            id: receipt.id,
            enqueuedAt: 100,
            firstClaimAt: 110,
            lastClaimAt: 60_110,
            completedAt: null,
            claims: 2,
            completions: 0,
          },
        ],
        verdicts: new Map(),
      }),
    ).toMatchObject({
      p95QueueMs: 10,
      p95JudgeMs: null,
      retryCount: 1,
      completed: 0,
      finalVerdicts: {},
      passed: false,
    });
  });

  it("treats duplicate final writes as an incomplete submission", () => {
    expect(
      createLoadReport({
        ...metadata,
        attempted: 1,
        receipts: [{ id: id(1), acceptMs: 5 }],
        telemetry: [
          {
            id: id(1),
            enqueuedAt: 100,
            firstClaimAt: 110,
            lastClaimAt: 110,
            completedAt: 131,
            claims: 1,
            completions: 2,
          },
        ],
        verdicts: new Map([[id(1), "AC"]]),
      }),
    ).toMatchObject({ completed: 0, finalVerdicts: {}, passed: false });
  });

  it("posts two valid fixtures and reads the judged result as each receipt's owner", async () => {
    const origin = "http://127.0.0.1:4321";
    const students = ["fixture-a", "fixture-b"];
    const posted = new Set<string>();
    const read = new Set<string>();
    const request: typeof fetch = async (url, options) => {
      const headers = new Headers(options?.headers);
      const owner = headers.get("Authorization");
      const index = students.findIndex(
        (student) => owner === `Bearer student:${student}`,
      );
      const student = students[index];
      const submissionId = id(index + 1);
      const address =
        typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
      if (!student || options?.redirect !== "error")
        return new Response(null, { status: 400 });
      if (options.method === "POST") {
        const body: unknown =
          typeof options.body === "string" ? JSON.parse(options.body) : null;
        if (
          address !== `${origin}/labs/fixture-lab/submissions` ||
          headers.get("Content-Type") !== "application/json" ||
          headers.get("Idempotency-Key") !== `load-${student}` ||
          typeof body !== "object" ||
          body === null ||
          !("source" in body) ||
          typeof body.source !== "string" ||
          !body.source.includes("int main()")
        )
          return new Response(null, { status: 400 });
        posted.add(student);
        await Promise.resolve();
        if (posted.size !== 2) return new Response(null, { status: 503 });
        return Response.json(
          { id: submissionId, status: "queued" },
          {
            status: 202,
            headers: { Location: `/submissions/${submissionId}` },
          },
        );
      }
      if (address !== `${origin}/submissions/${submissionId}`) {
        return new Response(null, { status: 404 });
      }
      read.add(student);
      return Response.json({
        id: submissionId,
        status: "judged",
        result: { verdict: "AC", tests: [{ verdict: "AC" }] },
      });
    };
    const report = await runSubmissionLoad({
      ...metadata,
      baseUrl: origin,
      labId: "fixture-lab",
      students,
      request,
      signal: AbortSignal.timeout(500),
      readTelemetry: () => telemetry.slice(0, 2),
    });
    expect(report).toMatchObject({
      attempted: 2,
      accepted: 2,
      distinctReceipts: 2,
      completed: 2,
      finalVerdicts: { AC: 2 },
      passed: true,
    });
    expect([...posted].sort()).toEqual(students);
    expect([...read].sort()).toEqual(students);
  });

  it("rejects cross-origin receipt locations and bounds pending work", async () => {
    let statusReads = 0;
    const report = await runSubmissionLoad({
      ...metadata,
      baseUrl: "http://[::1]:4321",
      labId: "fixture-lab",
      students: ["fixture-a", "fixture-b"],
      request: (_url, options) => {
        if (options?.method !== "POST") statusReads++;
        const foreign = new Headers(options?.headers)
          .get("Authorization")
          ?.endsWith("fixture-a");
        const submissionId = foreign ? id(1) : id(2);
        return Promise.resolve(
          Response.json(
            { id: submissionId, status: "queued" },
            {
              status: 202,
              headers: {
                Location: foreign
                  ? `https://example.org/submissions/${submissionId}`
                  : `/submissions/${submissionId}`,
              },
            },
          ),
        );
      },
      signal: AbortSignal.timeout(25),
      readTelemetry: () => [],
    });
    expect(report).toMatchObject({
      attempted: 2,
      accepted: 1,
      distinctReceipts: 1,
      completed: 0,
      passed: false,
    });
    expect(statusReads).toBe(0);
  });

  it("aborts a loopback response that stops after sending its headers", async () => {
    let headersSent = false;
    await withLoopbackServer(
      (_request, response) => {
        response.writeHead(202, { Location: `/submissions/${id(1)}` });
        response.write('{"status":"queued",');
        headersSent = response.headersSent;
      },
      async (baseUrl) => {
        const report = await runSubmissionLoad({
          ...metadata,
          baseUrl,
          labId: "fixture-lab",
          students: ["fixture-a"],
          signal: AbortSignal.timeout(500),
          readTelemetry: () => [],
        });
        expect(report).toMatchObject({
          attempted: 1,
          accepted: 0,
          completed: 0,
          p95AcceptMs: null,
          passed: false,
        });
        expect(headersSent).toBe(true);
      },
    );
  });

  it("keeps a loopback HTTP rejection out of the accepted count", async () => {
    const receiptId = id(1);
    await withLoopbackServer(
      (request, response) => {
        if (request.headers.authorization === "Bearer student:fixture-b") {
          response.writeHead(429).end();
        } else if (request.method === "POST") {
          response
            .writeHead(202, { Location: `/submissions/${receiptId}` })
            .end(JSON.stringify({ id: receiptId, status: "queued" }));
        } else {
          response.writeHead(200).end(
            JSON.stringify({
              id: receiptId,
              status: "judged",
              result: { verdict: "AC", tests: [{ verdict: "AC" }] },
            }),
          );
        }
      },
      async (baseUrl) => {
        const report = await runSubmissionLoad({
          ...metadata,
          baseUrl,
          labId: "fixture-lab",
          students: ["fixture-a", "fixture-b"],
          signal: AbortSignal.timeout(1_000),
          readTelemetry: () => telemetry.slice(0, 1),
        });
        expect(report).toMatchObject({
          attempted: 2,
          accepted: 1,
          distinctReceipts: 1,
          completed: 1,
          finalVerdicts: { AC: 1 },
          passed: false,
        });
      },
    );
  });

  it.each([
    "http://localhost:4321",
    "https://127.0.0.1:4321",
    "http://127.0.0.1:4321/path",
    "http://127.0.0.1:4321@example.org",
    "http://2130706433:4321",
    "http://192.0.2.1:4321",
    "http://127.0.0.1:65536",
  ])("refuses the target %s", (target) => {
    expect(() => parseLoopbackOrigin(target)).toThrow(/loopback/i);
  });
});
