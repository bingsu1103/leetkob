import { strict as assert } from "node:assert";
import { once } from "node:events";
import { createServer } from "node:http2";
import { test } from "node:test";
import { http2Client } from "./http2.mjs";

async function fixture(t, handle) {
  const server = createServer();
  let connections = 0;
  server.on("session", () => connections++);
  server.on("stream", handle);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const client = http2Client(origin);
  t.after(() => {
    client.close();
    server.close();
  });
  return { origin, client, connections: () => connections };
}

test("HTTP/2 multiplexes eighty isolated receipts and ends GET with the headers", async (t) => {
  const { origin, client, connections } = await fixture(
    t,
    (stream, headers, flags) => {
      if (headers[":method"] === "GET") {
        assert.equal(flags & 1, 1);
        stream.respond({ ":status": 429, "retry-after": "4" });
        stream.end();
        return;
      }
      const id = headers["x-leetkob-account"];
      assert.equal(headers.cookie, "session=" + id);
      assert.equal(headers[":path"], "/send?i=" + id);
      let body = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => (body += chunk));
      stream.on("end", () => {
        assert.equal(body, id);
        stream.respond({
          ":status": 202,
          location: "/submissions/" + id,
          "set-cookie": ["a=" + id, "b=other"],
        });
        stream.end(JSON.stringify({ id }));
      });
    },
  );
  await Promise.all(
    Array.from({ length: 80 }, async (_, i) => {
      const id = String(i);
      const reply = await client.request(origin + "/send?i=" + id, {
        method: "POST",
        headers: { Cookie: "session=" + id, "X-Leetkob-Account": id },
        body: id,
      });
      assert.equal(reply.status, 202);
      assert.equal(reply.headers.get("location"), "/submissions/" + id);
      assert.deepEqual(reply.headers.getSetCookie(), ["a=" + id, "b=other"]);
      assert.equal((await reply.json()).id, id);
    }),
  );
  const response = await client.request(origin + "/check", { method: "GET" });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "4");
  assert.equal(connections(), 1);
});
test("HTTP/2 refuses cross-origin requests, leaves redirects unfollowed and honors abort", async (t) => {
  const { origin, client } = await fixture(t, (stream, headers) => {
    if (headers[":path"] === "/redirect") {
      stream.respond({ ":status": 302, location: "https://example.invalid/" });
      stream.end();
    }
  });
  assert.throws(() =>
    client.request("https://example.invalid/", { method: "GET" }),
  );
  const r = await client.request(origin + "/redirect", { method: "GET" });
  assert.equal(r.status, 302);
  await assert.rejects(
    client.request(origin + "/hang", {
      method: "GET",
      signal: globalThis.AbortSignal.timeout(100),
    }),
  );
});
