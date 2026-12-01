import { Buffer } from "node:buffer";
import { once } from "node:events";
import { Agent, request as httpRequest } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";

const { AbortSignal, Response, performance } = globalThis;
const source = `#include <iostream>

int main() {
  int value = 0;
  if (std::cin >> value) std::cout << value << '\\n';
}`;
const verdictNames = new Set(["AC", "WA", "TLE", "MLE", "RE", "CE"]);
const directConnections = new Agent({ keepAlive: false });

function p95(samples) {
  if (samples.length === 0) return null;
  const sorted = samples.toSorted((left, right) => left - right);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

function elapsed(start, end) {
  return start !== null && end !== null && end >= start ? [end - start] : [];
}

export function createLoadReport({
  commit,
  environment,
  attempted,
  receipts,
  telemetry,
  verdicts,
}) {
  const distinct = new Set(receipts.map(({ id }) => id));
  const measured = telemetry.filter(({ id }) => distinct.has(id));
  const judged = measured.filter(
    ({ id, completions }) =>
      completions === 1 && verdictNames.has(verdicts.get(id)),
  );
  const finalVerdicts = {};
  for (const { id } of judged) {
    const verdict = verdicts.get(id);
    finalVerdicts[verdict] = (finalVerdicts[verdict] ?? 0) + 1;
  }
  const p95QueueMs = p95(
    measured.flatMap(({ enqueuedAt, firstClaimAt }) =>
      elapsed(enqueuedAt, firstClaimAt),
    ),
  );
  const p95JudgeMs = p95(
    judged.flatMap(({ lastClaimAt, completedAt }) =>
      elapsed(lastClaimAt, completedAt),
    ),
  );
  return {
    commit,
    environment,
    attempted,
    accepted: receipts.length,
    distinctReceipts: distinct.size,
    completed: judged.length,
    p95AcceptMs: p95(receipts.map(({ acceptMs }) => acceptMs)),
    p95QueueMs,
    p95JudgeMs,
    retryCount: measured.reduce(
      (total, { claims }) => total + Math.max(0, claims - 1),
      0,
    ),
    finalVerdicts,
    passed:
      receipts.length === attempted &&
      distinct.size === attempted &&
      telemetry.length === attempted &&
      judged.length === attempted &&
      finalVerdicts.AC === attempted,
  };
}

export function parseLoopbackOrigin(value) {
  const match = /^http:\/\/(127\.0\.0\.1|\[::1\]):(\d{1,5})\/?$/.exec(value);
  if (!match || Number(match[2]) > 65_535) {
    throw new Error(
      "Use a loopback origin with an explicit port, such as http://127.0.0.1:0.",
    );
  }
  return { host: match[1].replace(/^\[|\]$/g, ""), port: Number(match[2]) };
}

export async function waitForPoll(ms, signal) {
  try {
    await delay(ms, undefined, { signal });
  } catch (error) {
    if (!signal.aborted) throw error;
  }
}

async function requestFixture(url, { method, headers, body, signal }) {
  const outbound = httpRequest(url, {
    method,
    headers,
    signal,
    agent: directConnections,
  });
  const received = once(outbound, "response");
  outbound.end(body);
  const [response] = await received;
  const { statusCode, headers: responseHeaders } = response;
  if (statusCode !== 200 && statusCode !== 202) {
    response.resume();
    return new Response(null, { status: statusCode });
  }
  const content = Buffer.concat(await Array.fromAsync(response));
  const location = responseHeaders.location;
  return new Response(content, {
    status: statusCode,
    ...(location ? { headers: { Location: location } } : {}),
  });
}

export async function runSubmissionLoad({
  baseUrl,
  labId,
  students,
  request = requestFixture,
  signal,
  readTelemetry,
  commit,
  environment,
}) {
  const { port } = parseLoopbackOrigin(baseUrl);
  if (port === 0)
    throw new Error("The fixture API must be listening on loopback.");
  const origin = new URL(baseUrl).origin;

  async function json(path, student, expectedStatus, write = {}) {
    try {
      const response = await request(origin + path, {
        ...write,
        headers: {
          Authorization: `Bearer student:${student}`,
          ...write.headers,
        },
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
      });
      if (response.status !== expectedStatus) return undefined;
      return {
        body: await response.json(),
        location: response.headers.get("Location"),
      };
    } catch {
      return undefined;
    }
  }

  const responses = await Promise.all(
    students.map(async (student) => {
      const started = performance.now();
      const receipt = await json(
        `/labs/${encodeURIComponent(labId)}/submissions`,
        student,
        202,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": `load-${student}`,
          },
          body: JSON.stringify({ source }),
        },
      );
      const id = receipt?.body?.id;
      if (
        typeof id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
          id,
        ) ||
        receipt.body.status !== "queued" ||
        receipt.location !== `/submissions/${id}`
      )
        return undefined;
      return { id, student, acceptMs: Math.round(performance.now() - started) };
    }),
  );
  const receipts = responses.filter(Boolean);
  const owners = new Map(receipts.map(({ id, student }) => [id, student]));
  const verdicts = new Map();
  const checked = new Set();
  let telemetry = readTelemetry();

  while (!signal.aborted && checked.size < owners.size) {
    const ready = telemetry.filter(
      ({ id, completions }) =>
        completions > 0 && owners.has(id) && !checked.has(id),
    );
    await Promise.all(
      ready.map(async ({ id }) => {
        checked.add(id);
        const response = await json(`/submissions/${id}`, owners.get(id), 200);
        const body = response?.body;
        if (
          body?.id === id &&
          body.status === "judged" &&
          verdictNames.has(body.result?.verdict) &&
          Array.isArray(body.result.tests)
        ) {
          verdicts.set(id, body.result.verdict);
        }
      }),
    );
    if (checked.size === owners.size) break;
    await waitForPoll(250, signal);
    telemetry = readTelemetry();
  }
  return createLoadReport({
    commit,
    environment,
    attempted: students.length,
    receipts,
    telemetry: readTelemetry(),
    verdicts,
  });
}
