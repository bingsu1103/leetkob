import type { CppFact } from "../../constraints/domain/ban-list.policy.js";

export function parseCppFacts(output: string): readonly CppFact[] | undefined {
  const stdout = output.trimEnd();
  if (!stdout) return [];

  const facts: CppFact[] = [];
  for (const record of stdout.split("\n")) {
    const [kind, row, library, name, ...extra] = record.split("\t");
    const line = Number(row);
    if (
      (kind !== "call" &&
        kind !== "reference" &&
        kind !== "type" &&
        kind !== "statement" &&
        kind !== "header" &&
        kind !== "address" &&
        kind !== "opaque") ||
      !Number.isSafeInteger(line) ||
      line < 1 ||
      (library !== "0" && library !== "1") ||
      !name ||
      extra.length
    ) {
      return undefined;
    }
    facts.push({ kind, name, line, library: library === "1" });
  }
  return facts;
}
