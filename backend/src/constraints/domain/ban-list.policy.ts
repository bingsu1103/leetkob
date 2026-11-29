import type { ConstraintVerdict } from "./constraint.model.js";

export interface CppFact {
  kind:
    | "call"
    | "reference"
    | "type"
    | "statement"
    | "header"
    | "address"
    | "opaque";
  name: string;
  line: number;
  library?: boolean;
}

export interface BanList {
  mode: "call" | "use";
  names: readonly string[];
}

// A sentence that names an exception or an alternative does not only list bans.
const EXCEPTION =
  /\b(?:except|unless|but|instead|rather|allowed|permitted|fine|okay|ok|may|can)\b|,\s*(?:and\s+)?use\b/i;

function isAmbiguous(text: string): boolean {
  return text
    .trim()
    .split(/[.;]\s+/)
    .some(
      (sentence) =>
        sentence.includes("`") &&
        (EXCEPTION.test(sentence) || !/^Do not (?:use|call)\b/.test(sentence)),
    );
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
    names: isAmbiguous(text) ? [] : names,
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

  // Facts that can hide a banned call rule out a confident pass.
  const leaves = list.names.map((name) => name.split("::").at(-1) ?? "");
  const isInternalVariant = ({ kind, name, library }: CppFact) => {
    const leaf = name.split("::").at(-1) ?? "";
    if ((kind !== "call" && kind !== "address") || !library) return false;
    // Global reserved names are calls the compiler generates, such as __cxa_*.
    if (!name.includes("::") || !leaf.startsWith("__")) return false;
    const plain = leaf.replace(/^_+/, "");
    return leaves.some(
      (banned) =>
        plain === banned ||
        (banned.length >= 4 &&
          plain.split("_").some((part) => part.endsWith(banned))),
    );
  };
  const names = new Set(list.names.map((name) => name.replace(/^::/, "")));
  const sourceLines = source.split(/\r?\n/);
  const hits = new Set<number>();
  let hidden = false;
  for (const fact of facts) {
    const matches =
      names.has(fact.name) ||
      (fact.library === true && names.has(fact.name.split("::").at(-1) ?? ""));
    hidden ||=
      fact.kind === "opaque" ||
      (fact.kind === "address" && matches) ||
      ((fact.kind === "call" || fact.kind === "address") &&
        /^dlv?sym$/.test(fact.name)) ||
      isInternalVariant(fact);
    if (fact.kind === "address" || fact.kind === "opaque") continue;
    if (list.mode === "call" && fact.kind !== "call") continue;
    if (matches) {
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
  if (evidence.length) return { verdict: "violation", evidence };
  return { verdict: hidden ? "unsure" : "pass", evidence };
}
