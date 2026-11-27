import { expect, it } from "vitest";

it.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "keeps exact comparison by default and supports a trailing whitespace policy per lab",
  async () => {
    const { judgeInDocker } = await import(
      "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
    );
    const source = '#include <iostream>\nint main() { std::cout << "42 \\n"; }';
    const test = { input: "", expectedOutput: "42\n" };
    const outputComparison = "ignore-trailing-whitespace" as const;
    const result = await judgeInDocker(source, [
      test,
      { ...test, outputComparison },
      { ...test, outputComparison, expectedOutput: "4 2\n" },
      { ...test, outputComparison, expectedOutput: "42\n\n" },
    ]);
    expect(result.tests.map(({ verdict }) => verdict)).toEqual([
      "WA",
      "AC",
      "WA",
      "WA",
    ]);
  },
  30_000,
);

it.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
  "preserves horizontal whitespace inside an LF-delimited output line",
  async () => {
    const { judgeInDocker } = await import(
      "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
    );
    const source =
      '#include <iostream>\nint main() { std::cout << "x \\u2028y\\n"; }';
    const result = await judgeInDocker(source, [
      {
        input: "",
        expectedOutput: "x\u2028y\n",
        outputComparison: "ignore-trailing-whitespace",
      },
    ]);
    expect(result.verdict).toBe("WA");
  },
  30_000,
);
