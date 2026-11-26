import { describe, expect, it, vi } from "vitest";

import { createConstraintChecker } from "../backend/src/constraints/application/check-constraints.use-case.js";
import type { CppFact } from "../backend/src/constraints/domain/ban-list.policy.js";

const constraints = [
  {
    id: "a",
    text: "Do not call a library sort: `std::sort`, `qsort`.",
    deduction: 3,
  },
  {
    id: "b",
    text: "Use the algorithm described in the statement.",
    deduction: 3,
  },
];

describe("constraint routing", () => {
  it("decides ban lists and sends only semantic rules to the optional model", async () => {
    const facts: CppFact[] = [{ kind: "call", name: "std::sort", line: 2 }];
    const model = vi.fn(() =>
      Promise.resolve({
        verdict: "pass" as const,
        evidence: [],
      }),
    );
    const analyze = vi.fn(() => Promise.resolve(facts));
    const checker = createConstraintChecker({ analyze, model });
    const source = "// original line\n  std::sort(begin, end);";
    const results = await checker(source, constraints);

    expect(results).toEqual([
      {
        constraint: "a",
        method: "hard-rule",
        verdict: "violation",
        evidence: [{ line: 2, text: "  std::sort(begin, end);" }],
      },
      { constraint: "b", method: "model", verdict: "pass", evidence: [] },
    ]);
    expect(analyze).toHaveBeenCalledOnce();
    expect(model).toHaveBeenCalledExactlyOnceWith(source, constraints[1]);
  });

  it("decides bans with the model off and reports semantic rules as unsure", async () => {
    const model = vi.fn(() =>
      Promise.resolve({
        verdict: "pass" as const,
        evidence: [],
      }),
    );
    const checker = createConstraintChecker({
      analyze: () =>
        Promise.resolve([{ kind: "call", name: "mine::sort", line: 1 }]),
      model,
      modelOff: true,
    });
    expect(await checker("mine::sort(data);", constraints)).toEqual([
      { constraint: "a", method: "hard-rule", verdict: "pass", evidence: [] },
      { constraint: "b", method: "model-off", verdict: "unsure", evidence: [] },
    ]);
    expect(model).not.toHaveBeenCalled();
  });

  it("does not call the model when analysis fails or a ban list is malformed", async () => {
    const model = vi.fn(() =>
      Promise.resolve({
        verdict: "pass" as const,
        evidence: [],
      }),
    );
    const checker = createConstraintChecker({
      analyze: () => Promise.resolve(undefined),
      model,
    });
    expect(
      await checker("anything", [
        constraints[0]!,
        { id: "b", text: "Do not use library sorting.", deduction: 1 },
      ]),
    ).toEqual([
      { constraint: "a", method: "hard-rule", verdict: "unsure", evidence: [] },
      { constraint: "b", method: "hard-rule", verdict: "unsure", evidence: [] },
    ]);
    expect(model).not.toHaveBeenCalled();
  });
});

describe.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "GCC syntax analysis",
  () => {
    it("ignores a custom sort, comments, strings and an include used only for swap", async () => {
      const { analyzeCppInDocker } = await import(
        "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
      );
      const checker = createConstraintChecker({
        analyze: analyzeCppInDocker,
        modelOff: true,
      });
      const source = [
        "#include <algorithm>",
        "namespace mine { void sort(int*, int*) {} }",
        "int main() {",
        "  int a[] = {2, 1};",
        "  // std::sort(a, a + 2);",
        '  const char* trap = R"(std::sort(a, a + 2);)";',
        "  mine::sort(a, a + 2);",
        "  std::swap(a[0], a[1]);",
        "}",
      ].join("\n");
      expect(await checker(source, constraints.slice(0, 1))).toEqual([
        { constraint: "a", method: "hard-rule", verdict: "pass", evidence: [] },
      ]);
    }, 30_000);

    it("resolves macro and namespace alias calls and reports the invocation line", async () => {
      const { analyzeCppInDocker } = await import(
        "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
      );
      const checker = createConstraintChecker({
        analyze: analyzeCppInDocker,
        modelOff: true,
      });
      const source = [
        "#include <algorithm>",
        "namespace algo = std;",
        "#define ORDER algo::sort",
        "int main() { int a[] = {3, 1};",
        "  ORDER(a, a + 2);",
        "}",
      ].join("\n");
      expect(await checker(source, constraints.slice(0, 1))).toEqual([
        {
          constraint: "a",
          method: "hard-rule",
          verdict: "violation",
          evidence: [{ line: 5, text: "  ORDER(a, a + 2);" }],
        },
      ]);
    }, 30_000);

    it("recognizes loop statements, canonical container types and standard reverse members", async () => {
      const { analyzeCppInDocker } = await import(
        "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
      );
      const checker = createConstraintChecker({
        analyze: analyzeCppInDocker,
        modelOff: true,
      });
      const source = [
        "#include <vector>",
        "using Integers = std::vector<int>;",
        "int main() {",
        "  Integers values{1, 2};",
        "  for (int& x : values) ++x;",
        "  auto it = values.rbegin();",
        "}",
      ].join("\n");
      const results = await checker(source, [
        { id: "loop", text: "Do not use `for` or `goto`.", deduction: 1 },
        { id: "type", text: "Do not use `std::vector`.", deduction: 1 },
        { id: "reverse", text: "Do not use `rbegin`.", deduction: 1 },
      ]);
      expect(results.map(({ verdict }) => verdict)).toEqual([
        "violation",
        "violation",
        "violation",
      ]);
      expect(results[0]?.evidence).toContainEqual({
        line: 5,
        text: "  for (int& x : values) ++x;",
      });
      expect(
        results[1]?.evidence.some(({ line }) => line === 2 || line === 4),
      ).toBe(true);
      expect(results[2]?.evidence).toContainEqual({
        line: 6,
        text: "  auto it = values.rbegin();",
      });
    }, 30_000);
  },
);

describe.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "source mapping and statement checks",
  () => {
    it.each(['#line 2 "main.cpp"', '# 2 "alias.cpp" 1'])(
      "keeps remapped source lines out of evidence (%s)",
      async (directive) => {
        const { analyzeCppInDocker } = await import(
          "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
        );
        const checker = createConstraintChecker({
          analyze: analyzeCppInDocker,
          modelOff: true,
        });
        const source = [
          "#include <algorithm>",
          directive,
          "int main() { int a[] = {2, 1}; std::sort(a, a + 2); }",
        ].join("\n");
        expect(await checker(source, constraints.slice(0, 1))).toEqual([
          {
            constraint: "a",
            method: "hard-rule",
            verdict: "unsure",
            evidence: [],
          },
        ]);
      },
      30_000,
    );

    it("does not count the compiler's goto for a range loop", async () => {
      const { analyzeCppInDocker } = await import(
        "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
      );
      const checker = createConstraintChecker({
        analyze: analyzeCppInDocker,
        modelOff: true,
      });
      const ban = [{ id: "goto", text: "Do not use `goto`.", deduction: 1 }];
      expect(
        await checker(
          "int main() { int a[]={1,2}; for (int &x : a) ++x; }",
          ban,
        ),
      ).toEqual([
        {
          constraint: "goto",
          method: "hard-rule",
          verdict: "pass",
          evidence: [],
        },
      ]);
      const source = "int main() { goto done; done: return 0; }";
      expect(await checker(source, ban)).toEqual([
        {
          constraint: "goto",
          method: "hard-rule",
          verdict: "violation",
          evidence: [{ line: 1, text: source }],
        },
      ]);
    }, 30_000);
  },
);

it.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "resolves an unchanged local function pointer without convicting reassigned pointers",
  async () => {
    const { analyzeCppInDocker } = await import(
      "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
    );
    const checker = createConstraintChecker({
      analyze: analyzeCppInDocker,
      modelOff: true,
    });
    const source = [
      "#include <algorithm>",
      "void mine(int*, int*) {}",
      "int main() { int a[2]{};",
      "  void (*sort)(int*, int*) = &std::sort<int*>;",
      "  sort(a, a + 2);",
      "}",
    ].join("\n");
    const ban = constraints.slice(0, 1);
    expect(await checker(source, ban)).toEqual([
      {
        constraint: "a",
        method: "hard-rule",
        verdict: "violation",
        evidence: [{ line: 5, text: "  sort(a, a + 2);" }],
      },
    ]);
    expect(
      await checker(
        source.replace("  sort(a", "  sort = &mine;\n  sort(a"),
        ban,
      ),
    ).toEqual([
      { constraint: "a", method: "hard-rule", verdict: "pass", evidence: [] },
    ]);
  },
  30_000,
);
