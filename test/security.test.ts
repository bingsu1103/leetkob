import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConstraintDecision } from "../backend/src/constraints/application/constraint-checker.port.js";
import {
  evaluateBanList,
  readBanList,
  type CppFact,
} from "../backend/src/constraints/domain/ban-list.policy.js";
import { prepareModelInput } from "../backend/src/constraints/infrastructure/model-prompt.policy.js";
import { SqliteModelBudget } from "../backend/src/constraints/infrastructure/sqlite-model-budget.repository.js";
import { trimLineEnds } from "../backend/src/judging/domain/output-comparison.policy.js";
import { MAX_LABS_PER_CLASS } from "../backend/src/labs/domain/lab-definition.policy.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import {
  createAccessCode,
  verifyAccessCode,
} from "../backend/src/shared/presentation/http/access-code.js";
import { SUBMISSION_LIMITS } from "../backend/src/submissions/domain/submission.policy.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { saveSession, submissionKey } from "../frontend/src/session.js";
import { buildApp } from "./helpers/app.js";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const constraints = [{ id: "C1", text: "Use merge sort", deduction: 3 }];
const pass: ConstraintDecision[] = [
  { constraint: "C1", method: "model", verdict: "pass", evidence: [] },
];
const tests = [{ input: "1", expectedOutput: "1" }];

function openQueue() {
  const queue = new SqliteSubmissionQueue(":memory:");
  cleanups.push(() => queue.close());
  return queue;
}

function openLabs() {
  const labs = new SqliteLabRepository(":memory:");
  cleanups.push(() => labs.close());
  labs.assignTaToClass("ta-a", "class-a");
  labs.enrollStudent("student-a", "class-a");
  labs.seedLab(lab);
  return labs;
}

const lab = {
  id: "lab",
  classId: "class-a",
  title: "Lab",
  deadline: new Date("2099-01-01T00:00:00Z"),
  pendingReviewCount: 0,
  publishedAt: null,
  publishedBy: null,
  tests,
};

describe("output comparison", () => {
  it("matches the documented trailing whitespace rule", () => {
    const expected = (text: string) => text.replace(/[ \t]+(?=\r?\n|$)/g, "");
    for (let seed = 0; seed < 4 ** 6; seed += 1) {
      const text = Array.from(
        { length: 6 },
        (_, at) => " \r\nx"[Math.floor(seed / 4 ** at) % 4],
      ).join("");
      expect(trimLineEnds(text)).toBe(expected(text));
    }
  });

  it("stays fast on a megabyte of spaces", () => {
    const started = performance.now();
    trimLineEnds(" ".repeat(1024 * 1024) + "x");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("judging capacity", () => {
  const add = (queue: SqliteSubmissionQueue, student: string, key: string) =>
    queue.enqueue("lab", student, key, "src", tests, [], "", SUBMISSION_LIMITS);

  it("limits waiting attempts but still replays a known receipt", () => {
    const queue = openQueue();
    const first = add(queue, "a", "0");
    for (let i = 1; i < SUBMISSION_LIMITS.waitingPerLab; i += 1)
      add(queue, "a", String(i));
    expect(() => add(queue, "a", "next")).toThrow("submission-limit");
    expect(add(queue, "a", "0")).toEqual(first);
    expect(add(queue, "b", "0").matches).toBe(true);
    queue.complete(queue.claim(0, 1)!, { verdict: "AC", tests: [] });
    expect(add(queue, "a", "next").matches).toBe(true);
  });

  it("limits total attempts on a lab", () => {
    const queue = openQueue();
    for (let i = 0; i < SUBMISSION_LIMITS.attemptsPerLab; i += 1) {
      add(queue, "a", String(i));
      queue.complete(queue.claim(0, 1)!, { verdict: "WA", tests: [] });
    }
    expect(() => add(queue, "a", "next")).toThrow("submission-limit");
  });

  it("accepts eighty students at once and bounds the whole queue", () => {
    const queue = openQueue();
    for (let i = 0; i < 80; i += 1) add(queue, `student-${i}`, "key");
    const limits = { ...SUBMISSION_LIMITS, waitingTotal: 80 };
    expect(() =>
      queue.enqueue("lab", "late", "key", "src", tests, [], "", limits),
    ).toThrow("submission-limit");
  });

  it("serves another student before one student's backlog", () => {
    const queue = openQueue();
    for (let i = 0; i < 5; i += 1) add(queue, "busy", String(i));
    add(queue, "victim", "only");
    expect(queue.claim(0, 1000)?.studentId).toBe("busy");
    expect(queue.claim(0, 1000)?.studentId).toBe("victim");
  });

  it("keeps taking turns after a completed claim", () => {
    const queue = openQueue();
    add(queue, "busy", "1");
    add(queue, "busy", "2");
    add(queue, "victim", "only");
    const first = queue.claim(1, 1000)!;
    queue.complete(first, { verdict: "AC", tests: [] });
    expect(queue.claim(2, 1000)?.studentId).toBe("victim");
    expect(queue.claim(3, 1000)?.studentId).toBe("busy");
  });

  it("limits one student across labs and releases the write lock", () => {
    const queue = openQueue();
    const addTo = (lab: string) =>
      queue.enqueue(lab, "a", "k", "s", tests, [], "", SUBMISSION_LIMITS);
    for (let i = 0; i < SUBMISSION_LIMITS.waitingPerStudent; i += 1)
      addTo(`lab-${i}`);
    expect(() => addTo("next")).toThrow("submission-limit");
    expect(() => addTo("next")).toThrow("submission-limit");
    expect(add(queue, "b", "0").matches).toBe(true);
  });

  it("answers 429 over HTTP without losing the receipt of a retry", async () => {
    const app = buildApp({ store: openLabs(), queue: openQueue() });
    cleanups.push(() => app.close());
    const submit = (key: string) =>
      app.inject({
        method: "POST",
        url: "/labs/lab/submissions",
        headers: {
          authorization: "Bearer student:student-a",
          "idempotency-key": key,
        },
        payload: { source: "int main(){}" },
      });
    const first = await submit("0");
    for (let i = 1; i < SUBMISSION_LIMITS.waitingPerLab; i += 1)
      expect((await submit(String(i))).statusCode).toBe(202);
    const limited = await submit("next");
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["content-type"]).toContain(
      "application/problem+json",
    );
    expect(limited.json()).toMatchObject({
      type: "https://leetkob.example/problems/submission-limit",
    });
    expect((await submit("0")).json()).toEqual(first.json());
  });

  it("limits the labs of one class", () => {
    const labs = openLabs();
    for (let i = 1; i < MAX_LABS_PER_CLASS; i += 1) labs.create(lab);
    expect(() => labs.create(lab)).toThrow("lab-limit");
    expect(labs.create({ ...lab, classId: "class-b" }).classId).toBe("class-b");
  });
});

describe("resubmission", () => {
  function judge(queue: SqliteSubmissionQueue, student: string, key: string) {
    const { id } = queue.enqueue("lab", student, key, key, [], constraints);
    queue.complete(
      queue.claim(Date.now(), 60_000)!,
      { verdict: "AC", tests: [] },
      pass,
    );
    return id;
  }

  it("keeps a student with a confirmed violation in review", () => {
    const queue = openQueue();
    for (let i = 0; i < 20; i += 1) judge(queue, `student-${i}`, "k");
    const first = judge(queue, "cheat", "a");
    queue.reviews.recordReview("lab", first, "C1", {
      verdict: "violation",
      evidence: [{ line: 1, text: "a" }],
      reason: "r",
      reviewedBy: "ta-a",
      reviewedAt: "2026-01-01T00:00:00.000Z",
    });
    for (let i = 0; i < 30; i += 1) {
      const id = judge(queue, "cheat", `b${i}`);
      expect(
        queue.reviews
          .listReviews("lab")
          .find((item) => item.submissionId === id),
      ).toMatchObject({ required: true });
    }
  });

  it("does not redraw the pass sample", () => {
    const queue = openQueue();
    for (let i = 0; i < 20; i += 1) judge(queue, `student-${i}`, "k");
    const sampled = () =>
      queue.reviews.listReviews("lab").filter(({ required }) => required);
    const before = sampled().length;
    const all = new Map<string, string>();
    for (let i = 0; i < 20; i += 1)
      all.set(judge(queue, `student-${i}`, "again"), `student-${i}`);
    const chosen = sampled().map(({ submissionId }) => all.get(submissionId));
    for (let round = 0; round < 5; round += 1) {
      all.clear();
      for (let i = 0; i < 20; i += 1)
        all.set(judge(queue, `student-${i}`, `r${round}`), `student-${i}`);
      expect(
        sampled()
          .map(({ submissionId }) => all.get(submissionId))
          .sort(),
      ).toEqual([...chosen].sort());
    }
    expect(chosen).toHaveLength(before);
  });
});

describe("ban lists", () => {
  const ban = readBanList("Do not call `std::sort`, `qsort`.")!;
  const verdict = (fact: CppFact) =>
    evaluateBanList(ban, "int main(){}", [fact]).verdict;

  it.each<[CppFact, string]>([
    [{ kind: "call", name: "qsort", line: 1, library: true }, "violation"],
    [{ kind: "address", name: "qsort", line: 1, library: true }, "unsure"],
    [{ kind: "opaque", name: "symbol", line: 1 }, "unsure"],
    [{ kind: "call", name: "dlsym", line: 1, library: true }, "unsure"],
    [{ kind: "address", name: "dlsym", line: 1, library: true }, "unsure"],
    [{ kind: "call", name: "std::__sort", line: 1, library: true }, "unsure"],
    [
      { kind: "call", name: "std::__introsort_loop", line: 1, library: true },
      "unsure",
    ],
    [{ kind: "call", name: "std::__gcd", line: 1, library: true }, "pass"],
    [{ kind: "address", name: "mine::sort", line: 1 }, "pass"],
  ])("decides %o as %s", (fact, expected) => {
    expect(verdict(fact)).toBe(expected);
  });

  it("does not turn a permitted name into a ban", () => {
    const list = readBanList(
      "Do not use `std::sort`. Using `std::swap` is fine.",
    )!;
    expect(
      evaluateBanList(list, "std::swap(a, b);", [
        { kind: "call", name: "std::swap", line: 1, library: true },
      ]).verdict,
    ).toBe("unsure");
    expect(
      readBanList("Do not use `std::sort`. Use `std::swap`.")?.names,
    ).toEqual([]);
    expect(readBanList("Do not use `for`. Do not use `while`.")?.names).toEqual(
      ["for", "while"],
    );
    expect(
      readBanList("Do not use `for`. All repetition may use recursion.")?.names,
    ).toEqual(["for"]);
  });
});

describe("access codes", () => {
  const secret = "synthetic-secret-for-tests-only-000000";

  it("accepts only identities signed with the secret", () => {
    const code = createAccessCode("ta:ta-a", secret);
    expect(verifyAccessCode(`Bearer ${code}`, secret)).toBe("Bearer ta:ta-a");
    for (const forged of [
      undefined,
      "Bearer ta:ta-a",
      `Bearer ${code}x`,
      `Bearer ${code.replace("ta-a", "ta-b")}`,
      `Bearer ${createAccessCode("ta:ta-a", secret + "x")}`,
    ])
      expect(verifyAccessCode(forged, secret)).toBeUndefined();
  });

  it("rejects a self-asserted identity over HTTP", async () => {
    const app = buildApp({ store: openLabs(), accessCodeSecret: secret });
    cleanups.push(() => app.close());
    const read = (token: string) =>
      app.inject({
        url: "/labs/lab",
        headers: { authorization: `Bearer ${token}` },
      });
    expect((await read("ta:ta-a")).statusCode).toBe(401);
    expect((await read(createAccessCode("ta:ta-a", secret))).statusCode).toBe(
      200,
    );
  });

  it("authorizes lab creation before reading a large body", async () => {
    const app = buildApp({ store: openLabs(), queue: openQueue() });
    cleanups.push(() => app.close());
    const create = (authorization: string | undefined, classId = "class-a") =>
      app.inject({
        method: "POST",
        url: `/classes/${classId}/labs`,
        headers: { authorization, "content-type": "application/json" },
        payload: "{malformed",
      });
    expect((await create(undefined)).statusCode).toBe(401);
    expect((await create("Bearer student:student-a")).statusCode).toBe(403);
    expect((await create("Bearer ta:ta-a", "class-b")).statusCode).toBe(404);
    expect((await create("Bearer ta:ta-a")).statusCode).toBe(400);
    expect((await create("Bearer ta:ta-a", "%")).statusCode).toBe(400);
    const empty = await app.inject({
      method: "POST",
      url: "/classes/class-a/labs",
      headers: { "content-type": "application/json" },
    });
    expect(empty.statusCode).toBe(401);
  });

  it("ignores unsigned identities that arrive through a proxy", async () => {
    const app = buildApp({ store: openLabs() });
    cleanups.push(() => app.close());
    for (const name of ["x-forwarded-for", "forwarded"])
      expect(
        (
          await app.inject({
            url: "/labs/lab",
            headers: { authorization: "Bearer ta:ta-a", [name]: "for=1.2.3.4" },
          })
        ).statusCode,
      ).toBe(401);
  });

  it("sends protective headers with pages and errors", async () => {
    const app = buildApp({ store: openLabs() });
    cleanups.push(() => app.close());
    for (const url of ["/health", "/missing"]) {
      const { headers } = await app.inject({ url });
      expect(headers["content-security-policy"]).toContain(
        "frame-ancestors 'none'",
      );
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["x-content-type-options"]).toBe("nosniff");
    }
  });
});

describe("model privacy and budget", () => {
  it("removes contact details and student numbers, but keeps constants", () => {
    const { input } = prepareModelInput(
      "Call 0901234567 or 090 987 6543 for up to 10000000 items.",
      "c",
      [
        'const char* note = "toi la nguyen van an lop ctt";',
        'const char* phone = "090 123 4567";',
        "int account_23120001 = 1;",
        'const char* limit = "10000000";',
      ].join("\n"),
      [],
    );
    expect(input).not.toMatch(/0901234567|987 6543|nguyen|090 123|23120001/);
    expect(input.match(/10000000/g)).toHaveLength(2);
  });

  it("does not stall on a long run without an email", () => {
    const started = performance.now();
    prepareModelInput("s", "c", "a".repeat(64 * 1024), []);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("stops new labs from spending the whole month in one day", () => {
    const budget = new SqliteModelBudget(":memory:");
    cleanups.push(() => budget.close());
    const reserve = (labId: string, day: string) =>
      budget.reserve(labId, "2026-11", 60, 100, 500, day, 100);
    expect(reserve("one", "2026-11-01")).toBeDefined();
    expect(reserve("two", "2026-11-01")).toBeUndefined();
    expect(reserve("two", "2026-11-02")).toBeDefined();
  });
});

describe("browser session", () => {
  it("forgets pending source code on sign-out", () => {
    const values: Record<string, string> = {};
    const storage = Object.defineProperties(values, {
      getItem: { value: (key: string) => values[key] ?? null },
      setItem: {
        value: (key: string, value: string) => {
          values[key] = value;
        },
      },
      removeItem: {
        value: (key: string) => {
          delete values[key];
        },
      },
    });
    vi.stubGlobal("sessionStorage", storage);
    submissionKey("student:a", "lab", "int secret_source;");
    expect(JSON.stringify(values)).toContain("secret_source");
    saveSession(undefined);
    expect(Object.keys(values)).toEqual([]);
  });
});

const dockerTest = process.env.JUDGE_SANDBOX_TEST === "1";
describe.skipIf(!dockerTest)("hostile submissions in Docker", () => {
  const load = () =>
    import(
      "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
    );
  const cmp = "int cmp(const void*a,const void*b){return *(int*)a-*(int*)b;}\n";
  const signature =
    "void*,unsigned long,unsigned long,int(*)(const void*,const void*)";
  const main = (call: string) =>
    `int main(){int v[2]={2,1};${call};return v[0]-1;}`;
  const header = `#include <cstdlib>\n#include <algorithm>\n${cmp}`;

  it.each([
    [
      "assembler name",
      `${cmp}extern "C" void mine(${signature}) __asm__("qsort");\n${main("mine(v,2,4,cmp)")}`,
    ],
    [
      "renaming pragma",
      `#pragma redefine_extname mine qsort\n${cmp}extern "C" void mine(${signature});\n${main("mine(v,2,4,cmp)")}`,
    ],
    [
      "weak reference",
      `${cmp}static void mine(${signature}) __attribute__((weakref("qsort")));\n${main("mine(v,2,4,cmp)")}`,
    ],
    [
      "top-level assembly",
      `${cmp}__asm__(".set mine, qsort");\nextern "C" void mine(${signature});\n${main("mine(v,2,4,cmp)")}`,
    ],
    [
      "function table",
      `${header}void(*table[])(${signature})={std::qsort};\n${main("table[0](v,2,4,cmp)")}`,
    ],
    [
      "static member",
      `${header}struct S{static constexpr auto f=&std::qsort;};\n${main("S::f(v,2,4,cmp)")}`,
    ],
    [
      "local table",
      `${header}${main(`void(*t[])(${signature})={std::qsort};t[0](v,2,4,cmp)`)}`,
    ],
    [
      "template argument",
      `${header}template<class F>void go(F f,int*v){f(v,2,4,cmp);}\n${main("go(std::qsort,v)")}`,
    ],
    [
      "default argument",
      `${header}void go(int*v,void(*f)(${signature})=std::qsort){f(v,2,4,cmp);}\n${main("go(v)")}`,
    ],
    [
      "member initializer",
      `${header}struct S{void(*f)(${signature})=std::qsort;};\n${main("S s;s.f(v,2,4,cmp)")}`,
    ],
    [
      "a self-assigned pointer",
      `${header}${main(`void(*p)(${signature})=std::qsort;p=p;p(v,2,4,cmp)`)}`,
    ],
    [
      "a conditionally reassigned pointer",
      `${header}void other(${signature}){}\n${main(`void(*p)(${signature})=std::qsort;if(v[0]==9)p=other;p(v,2,4,cmp)`)}`,
    ],
    [
      "assembly that imitates the library",
      `${cmp}__asm__(".globl _ZSt21ios_base_library_initv\\n.set mine, qsort");\nextern "C" void mine(${signature});\n${main("mine(v,2,4,cmp)")}`,
    ],
    [
      "a mangled name",
      `${header}template void std::sort<int*>(int*,int*);\nextern "C" void _ZSt4sortIPiEvT_S1_(int*,int*);\n${main("_ZSt4sortIPiEvT_S1_(v,v+2)")}`,
    ],
    [
      "inline assembly",
      `${cmp}${main('__asm__("call qsort"::"D"(v),"S"(2),"d"(4),"c"(cmp):"memory")')}`,
    ],
    [
      "library internals",
      `${header}${main("std::__sort(v,v+2,__gnu_cxx::__ops::__iter_less_iter())")}`,
    ],
  ])("does not pass a banned call hidden by %s", async (_name, source) => {
    const { analyzeCppInDocker } = await load();
    const facts = await analyzeCppInDocker(source);
    const ban = readBanList("Do not call `std::sort` or `qsort`.")!;
    expect(evaluateBanList(ban, source, facts).verdict).not.toBe("pass");
  });

  it("still passes ordinary compliant code", async () => {
    const { analyzeCppInDocker } = await load();
    const source = `#include <algorithm>\n#include <functional>\n#include <iostream>\n#include <vector>
namespace mine{void sort(std::vector<int>&v){std::swap(v[0],v[1]);}}
struct Base{virtual ~Base()=default;virtual int f(){return 1;}};
int twice(int x){return 2*x;}
int main(){std::vector<int> v{2,1};int(*p)(int)=twice;int(*t[])(int)={twice};
std::function<int(int)> g=[&](int x){return p(x)+t[0](x);};Base b;Base&r=b;
mine::sort(v);for(int x:v)std::cout<<g(x)+r.f();}`;
    const ban = readBanList("Do not call `std::sort` or `qsort`.")!;
    expect(
      evaluateBanList(ban, source, await analyzeCppInDocker(source)).verdict,
    ).toBe("pass");
  });

  it.each([137, 152])("reports a voluntary exit %i as RE", async (code) => {
    const { judgeInDocker } = await load();
    expect(
      await judgeInDocker(`int main(){return ${code};}`, [
        { input: "", expectedOutput: "" },
      ]),
    ).toMatchObject({ verdict: "RE" });
  });

  it("compares a megabyte of spaces without stalling the worker", async () => {
    const { judgeInDocker } = await load();
    const started = performance.now();
    await judgeInDocker(
      "#include <cstdio>\nint main(){for(int i=0;i<1000000;i++)putchar(' ');putchar('x');}",
      [
        {
          input: "",
          expectedOutput: "y",
          outputComparison: "ignore-trailing-whitespace",
        },
      ],
    );
    expect(performance.now() - started).toBeLessThan(15_000);
  });

  it("can remove stale containers", async () => {
    const { removeStaleContainers } = await load();
    await expect(removeStaleContainers()).resolves.toBeUndefined();
  });
});

describe("existing databases", () => {
  it("adds the class index to labs stored before it existed", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const folder = mkdtempSync(join(tmpdir(), "leetkob-security-"));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, "labs.sqlite");
    const old = new DatabaseSync(file);
    old.exec(
      "CREATE TABLE labs (id TEXT PRIMARY KEY NOT NULL, record TEXT NOT NULL) STRICT",
    );
    old
      .prepare("INSERT INTO labs VALUES (?, ?)")
      .run(lab.id, JSON.stringify(lab));
    old.close();
    const labs = new SqliteLabRepository(file);
    expect(labs.findLab("lab")?.classId).toBe("class-a");
    labs.close();
    const reopened = new DatabaseSync(file);
    expect(reopened.prepare("SELECT class_id FROM labs").get()).toEqual({
      class_id: "class-a",
    });
    reopened.close();
  });
});
