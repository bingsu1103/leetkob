import type { StudentLabProgress } from "./api.js";
import { formatExactTime, ProgressBar } from "./ui.js";

const groups: readonly {
  attempt: StudentLabProgress["attempt"];
  label: string;
  redo?: string;
}[] = [
  { attempt: "missing", label: "Chưa nộp", redo: "làm bài" },
  { attempt: "pending", label: "Đang chờ hoặc đang chấm" },
  { attempt: "not-accepted", label: "Đã chấm, chưa AC", redo: "làm lại" },
  { attempt: "accepted", label: "Đã AC" },
];

export function StudentProgress({ labs }: { labs: StudentLabProgress[] }) {
  if (labs.length === 0) return <p className="soft">Chưa có bài tập</p>;
  const count = (test: (lab: StudentLabProgress) => boolean) =>
    labs.filter(test).length;
  return (
    <div className="stack">
      <ProgressBar
        label="Đã nộp"
        value={count(({ attempt }) => attempt !== "missing")}
        total={labs.length}
      />
      <ProgressBar
        label="Đạt AC"
        value={count(({ attempt }) => attempt === "accepted")}
        total={labs.length}
      />
      {groups.map(({ attempt, label, redo }) => {
        const entries = labs.filter((lab) => lab.attempt === attempt);
        if (entries.length === 0)
          return (
            <p className="soft" key={attempt}>
              {label} (0)
            </p>
          );
        return (
          <details key={attempt}>
            <summary>
              {label} ({entries.length})
            </summary>
            <ul className="recent">
              {entries.map(({ labId, title, status, deadline }) => {
                const open = status === "open";
                const path = `#/labs/${encodeURIComponent(labId)}`;
                return (
                  <li key={labId}>
                    <a href={open ? path : `${path}/history`}>
                      {title}, {open ? (redo ?? "mở bài") : "xem kết quả"}
                    </a>
                    <span className="soft block">
                      {open ? "Hạn nộp" : "Đã hết hạn"}{" "}
                      {formatExactTime(deadline)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
