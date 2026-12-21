import { useEffect, useState, type FormEvent } from "react";

import {
  errorMessage,
  listLabs,
  readClass,
  type ClassSummary,
  type LabSummary,
  type LabPage,
  type DifficultyGroup,
} from "./api.js";
import { LabMetadata, difficultyNames, levels } from "./LabMetadata.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, Title } from "./ui.js";

const labels = {
  draft: "Bản nháp",
  open: "Đang nhận bài",
  closed: "Hết hạn",
  published: "Đã công bố điểm",
};

const groups: readonly DifficultyGroup[] = [...levels, "unclassified"];

function ClassProgress({
  progress,
}: {
  progress: NonNullable<LabPage["progress"]>;
}) {
  return (
    <div className="class-progress">
      <h2>Số bài đạt AC trong lớp</h2>
      <ul>
        {groups.map((group) => {
          const { ac, total } = progress[group];
          return (
            <li key={group} className={group}>
              <div>
                <span>{difficultyNames[group]}</span>{" "}
                <strong>
                  {ac}/{total}
                </strong>
              </div>
              <progress
                aria-label={difficultyNames[group]}
                max={total || 1}
                value={ac}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ClassLabsPage({
  classId,
  session,
}: {
  classId: string;
  session: Session;
}) {
  const [entry, setEntry] = useState<ClassSummary>();
  const [result, setResult] = useState<LabPage>();
  const [loading, setLoading] = useState(true);
  const [difficulty, setDifficulty] = useState<DifficultyGroup | "">("");
  const [topic, setTopic] = useState("");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [status, setStatus] = useState<LabSummary["status"] | "">("");
  const [due, setDue] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setProblem("");
    void Promise.all([
      readClass(session.token, classId, controller.signal),
      listLabs(
        session.token,
        classId,
        {
          ...(term ? { q: term } : {}),
          ...(difficulty ? { difficulty } : {}),
          ...(topic ? { topic } : {}),
          ...(status ? { status } : {}),
          ...(cursor ? { cursor } : {}),
          ...(due
            ? { dueBefore: new Date(due + "T23:59:59.999").toISOString() }
            : {}),
        },
        controller.signal,
      ),
    ]).then(
      ([nextClass, next]) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setEntry(nextClass);
        setResult(next);
        setProblem("");
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setProblem(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [
    classId,
    session.token,
    term,
    status,
    due,
    difficulty,
    topic,
    cursor,
    retry,
  ]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCursor(null);
    setTerm(q.trim());
  }

  return (
    <main className="lab-catalog stack">
      <Title>{entry ? entry.name + " · Labs" : "Danh sách lab"}</Title>
      <div className="actions">
        <a href={`#/classes/${encodeURIComponent(classId)}`}>Về lớp</a>
        {session.role === "ta" && entry?.status === "active" && (
          <a
            className="primary"
            href={`#/classes/${encodeURIComponent(classId)}/new`}
          >
            Tạo lab
          </a>
        )}
        {session.role === "ta" && (
          <a href={`#/classes/${encodeURIComponent(classId)}/templates`}>
            Kho đề
          </a>
        )}
      </div>
      {session.role === "student" && result?.progress && (
        <ClassProgress progress={result.progress} />
      )}
      <form className="stack" onSubmit={search}>
        <label htmlFor="search-lab">Tìm theo tiêu đề</label>
        <div className="go">
          <input
            id="search-lab"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            maxLength={200}
          />
          <button>Tìm</button>
        </div>
        <div className="catalog-filters">
          <label>
            Độ khó
            <select
              value={difficulty}
              onChange={(event) => {
                setCursor(null);
                setDifficulty(
                  groups.find((group) => group === event.target.value) ?? "",
                );
              }}
            >
              <option value="">Tất cả</option>
              {groups.map((group) => (
                <option key={group} value={group}>
                  {difficultyNames[group]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Chủ đề
            <select
              value={topic}
              onChange={(event) => {
                setCursor(null);
                setTopic(event.target.value);
              }}
            >
              <option value="">Tất cả</option>
              {topic && !result?.availableTopics?.includes(topic) && (
                <option value={topic}>{topic}</option>
              )}
              {result?.availableTopics?.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trạng thái{" "}
            <select
              value={status}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === "" ||
                  value === "draft" ||
                  value === "open" ||
                  value === "closed" ||
                  value === "published"
                ) {
                  setCursor(null);
                  setStatus(value);
                }
              }}
            >
              <option value="">Tất cả</option>
              {Object.entries(labels)
                .filter(([value]) => value !== "draft" || session.role === "ta")
                .map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Hạn trước{" "}
            <input
              type="date"
              value={due}
              onChange={(event) => {
                setCursor(null);
                setDue(event.target.value);
              }}
            />
          </label>
        </div>
        {(q || term || difficulty || topic || status || due) && (
          <button
            type="button"
            className="plain clear-filters"
            onClick={() => {
              setQ("");
              setTerm("");
              setDifficulty("");
              setTopic("");
              setStatus("");
              setDue("");
              setCursor(null);
            }}
          >
            Xóa bộ lọc
          </button>
        )}
      </form>
      {problem && (
        <>
          <ErrorText>{problem}</ErrorText>
          <button
            className="plain"
            onClick={() => setRetry((count) => count + 1)}
          >
            Thử lại
          </button>
        </>
      )}
      {loading && <p role="status">Đang tải lab…</p>}
      {!loading && !problem && result?.items.length === 0 && (
        <p>Chưa có lab phù hợp.</p>
      )}
      {!loading && !problem && result && result.items.length > 0 && (
        <table className="data-table">
          <thead>
            <tr>
              <th>Lab</th>
              <th>Hạn nộp</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((lab) => (
              <tr key={lab.id}>
                <td>
                  {session.role === "admin" ? (
                    lab.title
                  ) : (
                    <a
                      href={
                        lab.status === "draft"
                          ? `#/classes/${encodeURIComponent(classId)}/drafts/${encodeURIComponent(lab.id)}`
                          : `#/labs/${encodeURIComponent(lab.id)}`
                      }
                    >
                      {lab.title || "Bản nháp chưa đặt tên"}
                    </a>
                  )}
                  <LabMetadata lab={lab} />
                </td>
                <td>{lab.deadline ? formatTime(lab.deadline) : "Chưa đặt"}</td>
                <td>{labels[lab.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!loading && !problem && result?.nextCursor && (
        <button className="plain" onClick={() => setCursor(result.nextCursor)}>
          Trang tiếp
        </button>
      )}
      {cursor && (
        <button className="plain" onClick={() => setCursor(null)}>
          Trang đầu
        </button>
      )}
    </main>
  );
}
