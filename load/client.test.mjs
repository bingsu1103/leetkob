import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { runLoad } from "./client.mjs";

const { Response } = globalThis;
const origin = "https://example.invalid";
const commit = "b".repeat(40);
const ac = { verdict: "AC", tests: [{ verdict: "AC" }] };
const idFor = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

function drill(count = 1, override = () => undefined, paceMs = 0) {
  let time = 0;
  const calls = [];
  const students = Array.from({ length: count }, (_, i) => ({
    username: "person" + i,
    password: "synthetic-value" + i,
  }));
  const sleep = async (ms) => {
    time += ms;
  };
  const request = async (url, options) => {
    const path = url.slice(origin.length);
    const call = { path, time, ...options };
    calls.push(call);
    const response = override(call, sleep);
    if (response) return response;
    if (path === "/version") return Response.json({ commit });
    if (path === "/auth/sessions") {
      const { username } = JSON.parse(call.body);
      return Response.json(
        { id: username, role: "student" },
        {
          status: 201,
          headers: {
            "Set-Cookie":
              "leetkob_session=" + username.padEnd(43, "x") + "; HttpOnly",
          },
        },
      );
    }
    const id = idFor(call.headers["X-Leetkob-Account"].slice(6));
    if (path === "/labs/echo/submissions") return receipt(id);
    if (path === "/submissions/" + id)
      return Response.json({ id, status: "judged", result: ac });
    throw new Error("unexpected path");
  };
  return {
    calls,
    students,
    run: () =>
      runLoad({
        origin,
        labId: "echo",
        paceMs,
        students,
        sleep,
        now: () => time,
        request,
      }),
  };
}
function receipt(id) {
  return Response.json(
    { id, status: "queued" },
    { status: 202, headers: { Location: "/submissions/" + id } },
  );
}

test("prelogin respects 20 per minute, isolates sessions and excludes setup from burst time", async () => {
  const { calls, run } = drill(80);
  const report = await run();
  assert.equal(report.ok, true);
  assert.equal(report.commit, commit);
  assert.equal(report.accepted, 80);
  assert.equal(report.final, 80);
  assert.equal(report.receiptIds.length, 80);
  assert.equal(report.elapsedMs, 0);
  const logins = calls.filter((c) => c.path === "/auth/sessions");
  assert.equal(logins.length, 80);
  assert.ok(logins[79].time >= 180000);
  const posts = calls.filter((c) => c.path === "/labs/echo/submissions");
  assert.equal(posts.length, 80);
  assert.equal(
    new Set(posts.map((c) => c.headers["Idempotency-Key"])).size,
    80,
  );
  for (const c of calls) {
    assert.equal(c.redirect, "error");
    if (c.body) assert.equal(c.headers.Origin, origin);
    if (!c.path.includes("submissions")) continue;
    assert.ok(c.time >= logins[79].time);
    assert.equal(
      c.headers.Cookie,
      "leetkob_session=" + c.headers["X-Leetkob-Account"].padEnd(43, "x"),
    );
  }
  assert.doesNotMatch(
    JSON.stringify(report),
    /person|synthetic|leetkob_session/,
  );
});
test("normalized duplicate usernames cause no HTTP traffic", async () => {
  const { calls, students, run } = drill(2);
  students[1].username = " PERSON0 ";
  assert.equal((await run()).ok, false);
  assert.equal(calls.length, 0);
});
test("repeated profile stops every submission", async () => {
  const { calls, run } = drill(2, (c) =>
    c.path === "/auth/sessions"
      ? Response.json(
          { id: "person0", role: "student" },
          {
            status: 201,
            headers: { "Set-Cookie": "leetkob_session=" + "x".repeat(43) },
          },
        )
      : undefined,
  );
  assert.equal((await run()).ok, false);
  assert.ok(!calls.some((c) => c.path.includes("submissions")));
});
test("429 preserves key, payload and first attempt latency", async () => {
  let retry = true;
  const { calls, run } = drill(1, (c) => {
    if (c.path.startsWith("/labs/") && retry) {
      retry = false;
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "2" },
      });
    }
  });
  const report = await run();
  assert.equal(report.ok, true);
  assert.equal(report.errors[429], 1);
  const [first, last] = calls.filter((c) => c.path.startsWith("/labs/"));
  assert.equal(
    first.headers["Idempotency-Key"],
    last.headers["Idempotency-Key"],
  );
  assert.equal(first.body, last.body);
  assert.equal(report.p50Ms, 2000);
  assert.equal(report.p95Ms, 2000);
  assert.equal(report.burstMs, 2000);
});
test("long Retry-After cannot extend the ten second burst", async () => {
  const { run, calls } = drill(1, (c) =>
    c.path.startsWith("/labs/")
      ? new Response(null, { status: 429, headers: { "Retry-After": "11" } })
      : undefined,
  );
  const report = await run();
  assert.equal(report.ok, false);
  assert.equal(calls.filter((c) => c.path.startsWith("/labs/")).length, 1);
});
test("duplicate receipts cannot count as two completions", async () => {
  const { run } = drill(2, (c) =>
    c.path.startsWith("/labs/") ? receipt(idFor(0)) : undefined,
  );
  const report = await run();
  assert.equal(report.ok, false);
  assert.equal(report.duplicates, 1);
  assert.equal(report.final, 1);
});
test("pending submissions expire at fifteen minutes", async () => {
  const { run } = drill(1, (c, sleep) => {
    if (c.path.startsWith("/submissions/")) {
      void sleep(899999);
      return Response.json({ id: idFor(0), status: "running" });
    }
  });
  const report = await run();
  assert.equal(report.ok, false);
  assert.equal(report.elapsedMs, 900000);
  assert.equal(report.errors.timeout, 1);
});
for (const [reason, response] of [
  ["503", () => new Response("synthetic", { status: 503 })],
  [
    "timeout",
    () => {
      throw new globalThis.DOMException("synthetic", "TimeoutError");
    },
  ],
  [
    "malformed",
    () =>
      Response.json({
        id: idFor(0),
        status: "judged",
        result: { verdict: "AC", tests: [{}] },
      }),
  ],
  [
    "malformed",
    () => Response.json({ id: idFor(1), status: "judged", result: ac }),
  ],
])
  test(
    "poll failure " + reason + " does not leak data or count as final",
    async () => {
      const { run } = drill(1, (c) =>
        c.path.startsWith("/submissions/") ? response() : undefined,
      );
      const report = await run();
      assert.equal(report.ok, false);
      assert.equal(report.final, 0);
      assert.equal(report.errors[reason], 1);
      assert.doesNotMatch(JSON.stringify(report), /synthetic/);
    },
  );

test("one throttled login waits for the next minute outside the burst", async () => {
  let first = true;
  const { calls, run } = drill(1, (c) => {
    if (c.path === "/auth/sessions" && first) {
      first = false;
      return new Response(null, { status: 429 });
    }
  });
  const report = await run();
  assert.equal(report.ok, true);
  assert.equal(report.errors[429], 1);
  assert.ok(calls.find((c) => c.path.startsWith("/labs/")).time >= 60000);
  assert.equal(report.elapsedMs, 0);
});
test("persistent login throttling aborts after one retry", async () => {
  const { calls, run } = drill(1, (c) =>
    c.path === "/auth/sessions"
      ? new Response(null, { status: 429 })
      : undefined,
  );
  const report = await run();
  assert.equal(report.ok, false);
  assert.equal(calls.filter((c) => c.path === "/auth/sessions").length, 2);
  assert.equal(report.attempted, 0);
});
test("local builds can finish with an explicitly unverified revision", async () => {
  const { run } = drill(1, (c) =>
    c.path === "/version" ? Response.json({ commit: null }) : undefined,
  );
  const report = await run();
  assert.equal(report.ok, true);
  assert.equal(report.commit, null);
  assert.equal(report.versionVerified, false);
});
test("latencies include slower polls and use nearest rank", async () => {
  const { run } = drill(2, (c, sleep) => {
    if (c.path === "/submissions/" + idFor(1))
      return setImmediate().then(async () => {
        await sleep(3700);
        return Response.json({ id: idFor(1), status: "judged", result: ac });
      });
  });
  const report = await run();
  assert.equal(report.p50Ms, 0);
  assert.equal(report.p95Ms, 3700);
  assert.equal(report.elapsedMs, 3700);
});

test("paced requests give all 80 first submissions priority over polling", async () => {
  const { calls, run } = drill(80, undefined, 100);
  const report = await run();
  assert.equal(report.ok, true);
  const requests = calls.filter((c) => c.path.includes("submissions"));
  assert.equal(requests.length, 160);
  assert.ok(requests.slice(0, 80).every((c) => c.method === "POST"));
  assert.ok(requests.slice(80).every((c) => c.method === "GET"));
});
