import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseRun } from "./input.mjs";

const students = Array.from({ length: 80 }, (_, i) => ({
  username: "synthetic" + i,
  password: "only-for-test-" + i,
}));
const body = JSON.stringify({ labId: "echo", students });
test("accepts an HTTPS origin and exactly eighty synthetic logins", () => {
  assert.deepEqual(parseRun("https://example.org/", body), {
    origin: "https://example.org",
    labId: "echo",
    students,
  });
  assert.equal(
    parseRun("http://127.0.0.1:3000", body).origin,
    "http://127.0.0.1:3000",
  );
});
test("rejects ambiguous destinations and refuses plaintext off loopback", () => {
  for (const url of [
    "https://user@example.org",
    "http://example.org",
    "https://example.org/login",
    "https://example.org/?id=1",
    "https://example.org/#a",
    "file:///tmp/db",
  ])
    assert.throws(() => parseRun(url, body));
});
test("rejects malformed, duplicate and incomplete cohorts before sending any login", () => {
  for (const data of [
    null,
    {},
    { labId: "a", students: students.slice(1) },
    { labId: "a", students: students.map(() => students[0]) },
    {
      labId: "a",
      students: [
        ...students.slice(1),
        { ...students[1], username: "Synthetic1" },
      ],
    },
    { labId: "..", students },
    { labId: "a", students: students.map(({ username }) => ({ username })) },
  ])
    assert.throws(() => parseRun("https://example.org", JSON.stringify(data)));
});
