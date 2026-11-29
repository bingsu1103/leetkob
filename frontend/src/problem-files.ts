import type { Constraint, NewLab } from "./api.js";

export interface ProblemFile {
  path: string;
  text: string;
}

export type ImportedProblem = Pick<
  NewLab,
  "title" | "statement" | "tests" | "constraints"
>;

function isConstraint(value: unknown): value is Constraint {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "text" in value &&
    typeof value.text === "string" &&
    "deduction" in value &&
    typeof value.deduction === "number"
  );
}

// Test files keep a byte order mark because the judge compares exact bytes.
const withoutBom = (text: string) => text.replace(/^\uFEFF/, "");

// Files come from one picked problem folder, so each path starts with its name.
export function readProblemFiles(
  files: readonly ProblemFile[],
): ImportedProblem {
  const title = files[0]?.path.split("/")[0] ?? "";
  const find = (path: string) =>
    files.find((file) => file.path === `${title}/${path}`)?.text;

  const statement = find("statement.md");
  const constraintsText = find("constraints.json");
  if (statement === undefined || constraintsText === undefined)
    throw new Error("Thư mục cần có statement.md và constraints.json.");

  const unpaired = files.find(
    ({ path }) =>
      path.startsWith(`${title}/tests/`) &&
      path.endsWith(".out") &&
      !files.some((file) => file.path === path.replace(/\.out$/, ".in")),
  );
  if (unpaired)
    throw new Error(`Tệp ${unpaired.path} không có tệp .in đi kèm.`);

  let constraints: unknown;
  try {
    constraints = JSON.parse(withoutBom(constraintsText));
  } catch {
    throw new Error("constraints.json không phải JSON hợp lệ.");
  }
  if (!Array.isArray(constraints) || !constraints.every(isConstraint))
    throw new Error(
      "Mỗi ràng buộc trong constraints.json cần id, text và deduction.",
    );

  const tests = files
    .filter(({ path }) => path.startsWith(`${title}/tests/`))
    .filter(({ path }) => path.endsWith(".in"))
    .sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }))
    .map(({ path, text }) => {
      const output = path.slice(title.length + 1).replace(/\.in$/, ".out");
      const expectedOutput = find(output);
      if (expectedOutput === undefined) throw new Error(`Thiếu tệp ${output}.`);
      return { input: text, expectedOutput };
    });
  if (tests.length === 0)
    throw new Error("Thư mục tests chưa có cặp tệp .in và .out.");

  return {
    title,
    statement: withoutBom(statement),
    tests,
    constraints: constraints.map(({ id, text, deduction }) => ({
      id,
      text,
      deduction,
    })),
  };
}

// The same line breaks as the server's evidence policy.
export function sourceLines(source: string): string[] {
  return source.split(/\r\n|\n|\r/);
}
