import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  createLab,
  decideReview,
  errorMessage,
  listReviews,
  publishLab,
  readGrade,
  readLab,
  readReview,
  readSubmission,
  submitCode,
  type NewLab,
  type ReviewItem,
} from "../frontend/src/api.js";
import {
  readProblemFiles,
  sourceLines,
  type ProblemFile,
} from "../frontend/src/problem-files.js";
import {
  attempts,
  loadSession,
  parseToken,
  recentLabs,
  rememberAttempt,
  rememberLab,
  resolveSubmission,
  saveSession,
  submissionKey,
} from "../frontend/src/session.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

const problem: ProblemFile[] = [
  { path: "demo/tests/10.in", text: "c" },
  { path: "demo/tests/2.in", text: "b\r\n" },
  { path: "demo/tests/2.out", text: "B \n" },
  { path: "demo/tests/10.out", text: "C" },
  { path: "demo/statement.md", text: "# Demo" },
  {
    path: "demo/constraints.json",
    text: JSON.stringify([{ id: "C1", text: "Rule", deduction: 3, tag: "x" }]),
  },
];
const without = (name: string) =>
  problem.filter(({ path }) => path !== `demo/${name}`);

describe("problem folder import", () => {
  it("pairs tests in numeric order and preserves their bytes", () => {
    expect(readProblemFiles(problem)).toEqual({
      title: "demo",
      statement: "# Demo",
      tests: [
        { input: "b\r\n", expectedOutput: "B \n" },
        { input: "c", expectedOutput: "C" },
      ],
      constraints: [{ id: "C1", text: "Rule", deduction: 3 }],
    });
  });

  it.each([
    [[], "statement.md"],
    [without("statement.md"), "statement.md"],
    [without("tests/2.out"), "tests/2.out"],
    [problem.filter(({ path }) => !path.includes("/tests/")), ".in"],
    [
      [
        ...without("constraints.json"),
        { path: "demo/constraints.json", text: "{" },
      ],
      "JSON",
    ],
    [
      [
        ...without("constraints.json"),
        { path: "demo/constraints.json", text: '[{"id":"C1"}]' },
      ],
      "deduction",
    ],
  ])("rejects an incomplete folder %#", (files, message) => {
    expect(() => readProblemFiles(files)).toThrow(message);
  });

  it("rejects an output without its input", () => {
    expect(() => readProblemFiles(without("tests/2.in"))).toThrow(
      "tests/2.out",
    );
  });

  it("keeps a byte order mark only in test files", () => {
    const imported = readProblemFiles(
      problem.map(({ path, text }) => ({ path, text: `\uFEFF${text}` })),
    );
    expect(imported.statement).toBe("# Demo");
    expect(imported.tests[1]).toEqual({
      input: "\uFEFFc",
      expectedOutput: "\uFEFFC",
    });
  });

  it("numbers lines like the review policy", () => {
    expect(sourceLines("a\r\nb\rc\nd")).toEqual(["a", "b", "c", "d"]);
  });
});

describe("session", () => {
  it("accepts only known roles with a header-safe identifier", () => {
    expect(parseToken(" ta:demo-ta ")).toEqual({
      token: "ta:demo-ta",
      role: "ta",
      label: "Trợ giảng demo-ta",
    });
    for (const token of ["", "ta:", "root:x", "ta:đạt", "ta:a b"])
      expect(parseToken(token)).toBeUndefined();
  });

  it("keeps history separate for each account and lab", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
    rememberLab("ta:a", "one");
    expect(rememberLab("ta:a", "two")).toEqual(["two", "one"]);
    expect(rememberLab("ta:a", "one")).toEqual(["one", "two"]);
    expect(recentLabs("ta:b")).toEqual([]);
    rememberAttempt("student:a", "one", "s1");
    expect(attempts("student:a", "one")).toEqual(["s1"]);
    expect(attempts("student:a", "two")).toEqual([]);
    saveSession(parseToken("ta:a"));
    expect(loadSession()?.token).toBe("ta:a");
    saveSession(undefined);
    expect(loadSession()).toBeUndefined();
  });

  it("does not store the access code in history", () => {
    const storage = memoryStorage();
    const setItem = vi.spyOn(storage, "setItem");
    vi.stubGlobal("localStorage", storage);
    rememberLab("ta:private-id", "lab");
    rememberAttempt("ta:private-id", "lab", "attempt");
    expect(JSON.stringify(setItem.mock.calls)).not.toContain("private-id");
  });

  it.each([true, false])(
    "keeps a submission key until its outcome is known (storage: %s)",
    (stored) => {
      if (stored) vi.stubGlobal("sessionStorage", memoryStorage());
      const lab = `retry-${stored}`;
      const first = submissionKey("student:a", lab, "A");
      const second = submissionKey("student:a", lab, "B");
      expect(second).not.toBe(first);
      expect(submissionKey("student:a", lab, "A")).toBe(first);
      expect(submissionKey("student:b", lab, "A")).not.toBe(first);
      resolveSubmission("student:a", lab, "A");
      expect(submissionKey("student:a", lab, "A")).not.toBe(first);
      expect(submissionKey("student:a", lab, "B")).toBe(second);
    },
  );

  it("works when storage is unavailable", () => {
    vi.stubGlobal("sessionStorage", undefined);
    vi.stubGlobal("localStorage", undefined);
    expect(() => saveSession(parseToken("ta:a"))).not.toThrow();
    expect(loadSession()).toBeUndefined();
    expect(recentLabs("ta:a")).toEqual([]);
  });
});

function stubFetch(reply: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(reply);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const problemResponse = (status: number, body: unknown) => () =>
  Promise.resolve(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/problem+json" },
    }),
  );
const type = (slug: string) => `https://leetkob.example/problems/${slug}`;

describe("API client", () => {
  it("follows the paths and methods of the contracts", async () => {
    const fetch = stubFetch(() => Promise.resolve(Response.json({})));
    const signal = new AbortController().signal;
    const item = { submissionId: "s", constraint: { id: "C1" } } as ReviewItem;
    await createLab("a/b", "ta:a", {} as NewLab);
    await readLab("l", "ta:a");
    await submitCode("l", "student:a", "int main(){}", "key");
    await readSubmission("s", "student:a", signal);
    await readGrade("s", "student:a", signal);
    await listReviews("l", "ta:a", signal);
    await readReview("l", "s", "ta:a", signal);
    await decideReview("l", item, "ta:a", { decision: "dismiss", reason: "r" });
    await publishLab("l", "ta:a");
    expect(
      fetch.mock.calls.map(([path, init]) => [init?.method, path]),
    ).toEqual([
      ["POST", "/classes/a%2Fb/labs"],
      ["GET", "/labs/l"],
      ["POST", "/labs/l/submissions"],
      ["GET", "/submissions/s"],
      ["GET", "/submissions/s/grade"],
      ["GET", "/labs/l/reviews"],
      ["GET", "/labs/l/reviews/s"],
      ["PUT", "/labs/l/reviews/s/C1"],
      ["POST", "/labs/l/publish"],
    ]);
    expect(fetch.mock.calls[2]?.[1]?.headers).toEqual({
      Authorization: "Bearer student:a",
      "Content-Type": "application/json",
      "Idempotency-Key": "key",
    });
    // The API rejects an empty POST that declares a JSON body.
    expect(fetch.mock.calls[8]?.[1]?.headers).toEqual({
      Authorization: "Bearer ta:a",
    });
  });

  it.each([
    [{ type: type("lab-not-found") }, "Không tìm thấy lab"],
    [{ type: type("reviews-pending"), pendingReviewCount: 3 }, "Còn 3 mục"],
    [{ type: type("new-problem") }, "từ chối"],
    [{}, "từ chối"],
    [null, "từ chối"],
    ["{", "từ chối"],
  ])("explains a problem response %#", async (body, message) => {
    stubFetch(problemResponse(409, body));
    const error: unknown = await publishLab("l", "ta:a").catch(
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ status: 409 });
    expect(errorMessage(error)).toContain(message);
  });

  it("separates connection failures from cancelled requests", async () => {
    stubFetch(() => Promise.reject(new TypeError("fetch failed")));
    await expect(readLab("l", "ta:a")).rejects.toThrow("Không kết nối được");
    const cancelled = AbortSignal.abort();
    await expect(readLab("l", "ta:a", cancelled)).rejects.not.toBeInstanceOf(
      ApiError,
    );
    expect(errorMessage(new Error("internal"))).not.toContain("internal");
  });

  it("does not trust an error page from a proxy", async () => {
    stubFetch(() =>
      Promise.resolve(new Response("<html>secret</html>", { status: 502 })),
    );
    await expect(readLab("l", "ta:a")).rejects.toThrow("từ chối");
  });
});
