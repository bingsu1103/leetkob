export type Difficulty = "easy" | "medium" | "hard";
export interface LabClassification {
  difficulty?: Difficulty;
  topics?: readonly string[];
}
export type DifficultyGroup = Difficulty | "unclassified";
export type ClassProgress = Record<
  DifficultyGroup,
  { ac: number; total: number }
>;

export function isDifficulty(value: unknown): value is Difficulty {
  return value === "easy" || value === "medium" || value === "hard";
}

export function normalizeTopic(value: string) {
  return value.trim().replace(/\s+/gu, " ");
}

export function distinctTopics(values: readonly string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseClassification(
  value: object,
): LabClassification | undefined {
  const result: LabClassification = {};
  if ("difficulty" in value) {
    if (!isDifficulty(value.difficulty)) return undefined;
    result.difficulty = value.difficulty;
  }
  if ("topics" in value) {
    if (!Array.isArray(value.topics)) return undefined;
    const topics: string[] = [];
    for (const topic of value.topics) {
      if (typeof topic !== "string") return undefined;
      const normalized = normalizeTopic(topic);
      if (normalized.length > 200) return undefined;
      topics.push(normalized);
    }
    result.topics = distinctTopics(topics);
  }
  return result;
}
