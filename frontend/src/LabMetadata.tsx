import type {
  Difficulty,
  DifficultyGroup,
  LabMetadata as Metadata,
} from "./api.js";

export const difficultyNames = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
  unclassified: "Chưa phân loại",
} satisfies Record<DifficultyGroup, string>;

export const levels: readonly Difficulty[] = ["easy", "medium", "hard"];
export function normalizeMetadata({ difficulty, topics }: Metadata): Metadata {
  const seen = new Set<string>();
  const unique = topics
    ?.map((t) => t.trim().replace(/\s+/g, " "))
    .filter((t) => {
      const key = t.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return { difficulty, topics: unique?.length ? unique : undefined };
}

export function LabMetadataFields({
  lab,
  onChange,
}: {
  lab: Metadata;
  onChange: (next: Metadata) => void;
}) {
  return (
    <div className="lab-metadata-fields">
      <label>
        Độ khó
        <select
          value={lab.difficulty ?? ""}
          onChange={(event) =>
            onChange({
              difficulty: levels.find((level) => level === event.target.value),
            })
          }
        >
          <option value="">{difficultyNames.unclassified}</option>
          {levels.map((level) => (
            <option key={level} value={level}>
              {difficultyNames[level]}
            </option>
          ))}
        </select>
      </label>
      <div>
        <label>
          Chủ đề
          <input
            value={lab.topics?.join(",") ?? ""}
            placeholder="Mảng, Sắp xếp"
            aria-describedby="topic-help"
            onChange={(event) =>
              onChange({ topics: event.target.value.split(",") })
            }
            onBlur={() => {
              const { topics } = normalizeMetadata(lab);
              if (topics?.join(",") !== lab.topics?.join(","))
                onChange({ topics });
            }}
          />
        </label>
        <p id="topic-help" className="soft">
          Phân cách các chủ đề bằng dấu phẩy.
        </p>
      </div>
    </div>
  );
}

export function LabMetadata({ lab }: { lab: Metadata }) {
  const group = lab.difficulty ?? "unclassified";
  return (
    <div className="lab-metadata">
      <span className={"level " + group}>{difficultyNames[group]}</span>
      {lab.topics?.map((topic) => (
        <span key={topic}>{topic}</span>
      ))}
    </div>
  );
}
