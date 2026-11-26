export interface Constraint {
  id: string;
  text: string;
  deduction: number;
}

export interface Evidence {
  line: number;
  text: string;
}

export interface ConstraintVerdict {
  verdict: "pass" | "violation" | "unsure";
  evidence: readonly Evidence[];
}

export interface CppFact {
  kind: "call" | "reference" | "type" | "statement" | "header";
  name: string;
  line: number;
  library?: boolean;
}

export interface BanList {
  mode: "call" | "use";
  names: readonly string[];
}

export function readBanList(text: string): BanList | undefined {
  const start = /^Do not (use|call)\b/.exec(text.trimStart());
  if (!start) return undefined;

  const names = Array.from(
    text.matchAll(/`([^`\r\n]+)`/g),
    ([, name]) => name?.trim() ?? "",
  );
  return {
    mode: start[1] === "call" ? "call" : "use",
    names,
  };
}

export function evaluateBanList(
  list: BanList,
  source: string,
  facts: readonly CppFact[] | undefined,
): ConstraintVerdict {
  if (
    facts === undefined ||
    list.names.length === 0 ||
    list.names.some(
      (name) =>
        !/^(?:::)?[a-zA-Z_]\w*(?:::[a-zA-Z_]\w*)*$|^<[^<>\s]+>$/.test(name),
    )
  ) {
    return { verdict: "unsure", evidence: [] };
  }

  const names = new Set(list.names.map((name) => name.replace(/^::/, "")));
  const sourceLines = source.split(/\r?\n/);
  const hits = new Set<number>();
  for (const fact of facts) {
    if (list.mode === "call" && fact.kind !== "call") continue;
    if (
      names.has(fact.name) ||
      (fact.library === true && names.has(fact.name.split("::").at(-1) ?? ""))
    ) {
      if (sourceLines[fact.line - 1] === undefined) {
        return { verdict: "unsure", evidence: [] };
      }
      hits.add(fact.line);
    }
  }
  const evidence = [...hits]
    .sort((a, b) => a - b)
    .map((line) => ({
      line,
      text: sourceLines[line - 1] ?? "",
    }));
  return { verdict: evidence.length ? "violation" : "pass", evidence };
}
