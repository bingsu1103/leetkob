const { process, URL, AbortSignal, fetch, console } = globalThis;
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";

const [, , base, ref = "pa5"] = process.argv;
const url = new URL(base);
assert(
  url.protocol === "https:" ||
    (url.protocol === "http:" && url.hostname === "127.0.0.1"),
  "Use HTTPS outside loopback",
);
const expected = execFileSync(
  "git",
  ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"],
  { encoding: "utf8" },
).trim();
const signal = AbortSignal.timeout(60000);
for (const [path, body] of [
  ["/health", { status: "ok" }],
  ["/version", { commit: expected }],
]) {
  const response = await fetch(new URL(path, url), {
    signal,
    redirect: "error",
    cache: "no-store",
  });
  assert.equal(response.status, 200, path);
  assert.deepEqual(await response.json(), body, path);
}
console.log(url.origin, "healthy at", expected);
