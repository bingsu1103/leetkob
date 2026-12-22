import { connect, sensitiveHeaders } from "node:http2";
import { URL } from "node:url";
import { Buffer } from "node:buffer";

const { Response, Headers } = globalThis;

// Share TLS across the burst, never a cookie jar. A stream is one attempt:
// only the workload decides if a submission can be retried.
export function http2Client(origin) {
  let session;
  function request(url, { method, headers, body, signal }) {
    const target = new URL(url);
    if (target.origin !== origin) throw new Error("Unexpected load target");
    if (!session || session.closed || session.destroyed) {
      session = connect(origin, { autoSelectFamilyAttemptTimeout: 2500 });
      const current = session;
      current.on("error", () => current.destroy());
      current.on("goaway", () => current.close());
      current.setTimeout(30000, () => current.close());
    }
    return new Promise((resolve, reject) => {
      const stream = session.request(
        {
          ":method": method,
          ":path": target.pathname + target.search,
          ...headers,
          [sensitiveHeaders]: ["cookie", "x-leetkob-account"],
        },
        { signal, endStream: body === undefined },
      );
      let status;
      const received = new Headers();
      const chunks = [];
      let size = 0;
      stream.on("response", (fields) => {
        status = fields[":status"];
        for (const key of ["location", "retry-after", "set-cookie"]) {
          for (const value of [fields[key]].flat()) {
            if (value !== undefined) received.append(key, value);
          }
        }
      });
      stream.on("data", (chunk) => {
        size += chunk.length;
        if (size > 1024 * 1024) stream.destroy(new Error("Oversized reply"));
        else chunks.push(chunk);
      });
      stream.on("error", reject);
      stream.on("end", () => {
        if (!status || stream.aborted || stream.rstCode) {
          reject(new Error("Incomplete HTTP/2 response"));
          return;
        }
        const empty = [204, 205, 304].includes(status);
        resolve(
          new Response(empty ? null : Buffer.concat(chunks), {
            status,
            headers: received,
          }),
        );
      });
      stream.on("close", () => reject(new Error("HTTP/2 stream closed")));
      if (body !== undefined) stream.end(body);
    });
  }
  return { request, close: () => session?.destroy() };
}
