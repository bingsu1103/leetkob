import type { Evidence } from "../../constraints/domain/constraint.model.js";

export function reviewEvidence(
  source: string,
  selected: readonly number[] | undefined,
  suggested: readonly Evidence[],
): Evidence[] | undefined {
  const lines = selected ?? suggested.map(({ line }) => line);
  const sourceLines = source.split(/\r\n|\n|\r/);
  const evidence: Evidence[] = [];
  for (const line of [...new Set(lines)].sort((a, b) => a - b)) {
    if (!Number.isSafeInteger(line) || line < 1) return undefined;
    const text = sourceLines[line - 1];
    if (text === undefined || text.trim() === "") return undefined;
    evidence.push({ line, text });
  }
  if (
    evidence.length === 0 ||
    (selected === undefined &&
      suggested.some(
        ({ line, text }) =>
          !evidence.some((entry) => entry.line === line && entry.text === text),
      ))
  )
    return undefined;
  return evidence;
}
