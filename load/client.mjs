import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { source, receiptId, finalVerdict } from "./protocol.mjs";

const { AbortSignal, performance } = globalThis;
const minute = 60_000;
const loginWindow = minute + 100;
const submissionBody = JSON.stringify({ source });

export async function runLoad({
  origin,
  labId,
  students,
  request = globalThis.fetch,
  now = () => performance.now(),
  sleep = delay,
  paceMs = 0,
}) {
  const errors = {};
  const report = {
    ok: false,
    commit: null,
    versionVerified: false,
    students: students.length,
    loggedIn: 0,
    attempted: 0,
    accepted: 0,
    distinctReceipts: 0,
    duplicates: 0,
    receiptIds: [],
    final: 0,
    finalVerdicts: {},
    errors,
    p50Ms: null,
    p95Ms: null,
    burstMs: null,
    elapsedMs: null,
    startedAt: null,
  };
  function failure(reason) {
    errors[reason] = (errors[reason] ?? 0) + 1;
  }
  async function json(path, expected, headers = {}, body, deadline = Infinity) {
    const remaining = deadline - now();
    if (remaining <= 0) return failure("timeout");
    const signal = AbortSignal.timeout(Math.min(15_000, Math.ceil(remaining)));
    try {
      const response = await request(origin + path, {
        method: body ? "POST" : "GET",
        headers: body
          ? { ...headers, Origin: origin, "Content-Type": "application/json" }
          : headers,
        body,
        redirect: "error",
        signal,
      });
      if (response.status !== expected) {
        failure(response.status);
        await response.body?.cancel();
        if (response.status === 429) {
          const retry = response.headers.get("Retry-After");
          return {
            retryMs:
              retry && /^\d+$/.test(retry)
                ? Math.max(250, Number(retry) * 1000)
                : 500,
          };
        }
        return;
      }
      const data = await response.json();
      if (now() >= deadline) return failure("timeout");
      return { data, headers: response.headers };
    } catch (error) {
      if (signal.aborted || error?.name === "TimeoutError")
        return failure("timeout");
      return failure(error instanceof SyntaxError ? "malformed" : "network");
    }
  }
  async function login({ username, password }) {
    const body = JSON.stringify({ username, password });
    let response = await json("/auth/sessions", 201, {}, body);
    // Another sign-in from this IP may already have consumed a slot.
    if (response?.retryMs && response.retryMs <= loginWindow) {
      await sleep(loginWindow);
      response = await json("/auth/sessions", 201, {}, body);
    }
    if (!response?.headers) return;
    const account = response.data?.id;
    const cookie = response.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .find((entry) => /^leetkob_session=[\w-]{43}$/.test(entry));
    if (
      typeof account !== "string" ||
      !account ||
      response.data.role !== "student" ||
      !cookie
    )
      return failure("invalidSession");
    report.loggedIn++;
    return { Cookie: cookie, "X-Leetkob-Account": account };
  }
  const usernames = new Set(
    students.map((s) => s.username.trim().toLowerCase()),
  );
  if (!students.length || usernames.size !== students.length) {
    failure("invalidStudents");
    return report;
  }
  const version = await json("/version", 200);
  if (!version?.headers) return report;
  const commit = version.data?.commit;
  if (
    commit !== null &&
    (typeof commit !== "string" || !/^[a-f0-9]{40}$/.test(commit))
  ) {
    failure("malformed");
    return report;
  }
  report.commit = commit;
  report.versionVerified = commit !== null;
  const sessions = new Map();
  for (let offset = 0; offset < students.length; offset += 20) {
    if (offset) await sleep(loginWindow);
    const batch = [];
    const group = students.slice(offset, offset + 20);
    for (let i = 0; i < group.length; i += 5) {
      batch.push(...(await Promise.all(group.slice(i, i + 5).map(login))));
    }
    for (const session of batch) {
      if (!session) return report;
      const id = session["X-Leetkob-Account"];
      if (sessions.has(id)) {
        failure("duplicateAccount");
        return report;
      }
      sessions.set(id, session);
    }
  }
  const ids = new Set();
  const latencies = [];
  const path = "/labs/" + encodeURIComponent(labId) + "/submissions";
  // Let the last login batch leave the proxy's rate window before timing.
  if (paceMs) await sleep(2000);
  let nextSlot = now();
  function waitTurn() {
    const slot = Math.max(nextSlot, now());
    nextSlot = slot + paceMs;
    return sleep(Math.max(0, slot - now()));
  }
  report.startedAt = new Date().toISOString();
  const start = now();
  const deadline = start + 15 * minute;
  async function submit(session) {
    const headers = { ...session, "Idempotency-Key": randomUUID() };
    // Reserve every initial POST before the first status poll joins the queue.
    if (paceMs) await waitTurn();
    const sent = now();
    for (let attempt = 0; attempt < 5; attempt++) {
      const time = now();
      if (time - start >= 10_000) return failure("burstTimeout");
      if (!attempt) report.attempted++;
      report.burstMs = Math.round(time - start);
      const response = await json(path, 202, headers, submissionBody, deadline);
      if (!response) return;
      if (response.retryMs) {
        if (attempt === 4 || now() + response.retryMs >= start + 10_000) return;
        await sleep(response.retryMs);
        continue;
      }
      const id = receiptId(response.data, response.headers.get("Location"));
      if (!id) return failure("malformed");
      report.accepted++;
      report.receiptIds.push(id);
      if (ids.has(id)) {
        report.duplicates++;
        return;
      }
      ids.add(id);
      return poll(id, session, sent);
    }
  }
  async function poll(id, session, sent) {
    while (now() < deadline) {
      if (paceMs) await waitTurn();
      if (now() >= deadline) break;
      const response = await json(
        "/submissions/" + id,
        200,
        session,
        undefined,
        deadline,
      );
      if (!response) return;
      const { data, retryMs } = response;
      if (!retryMs) {
        if (data?.id !== id) return failure("malformed");
        if (data.status === "judged") {
          const verdict = finalVerdict(data, id);
          if (!verdict) return failure("malformed");
          report.finalVerdicts[verdict] =
            (report.finalVerdicts[verdict] ?? 0) + 1;
          latencies.push(Math.round(now() - sent));
          return;
        }
        if (!["running", "queued"].includes(data.status))
          return failure("malformed");
      }
      await sleep(Math.max(0, Math.min(retryMs ?? 2_000, deadline - now())));
    }
    failure("timeout");
  }
  await Promise.all([...sessions.values()].map(submit));
  report.elapsedMs = Math.round(now() - start);
  report.distinctReceipts = ids.size;
  report.final = latencies.length;
  latencies.sort((a, b) => a - b);
  report.p50Ms = latencies[Math.ceil(0.5 * latencies.length) - 1] ?? null;
  report.p95Ms = latencies[Math.ceil(0.95 * latencies.length) - 1] ?? null;
  report.ok =
    report.finalVerdicts.AC === students.length &&
    Object.keys(errors).every((key) => key === "429");
  return report;
}
