import { useEffect, useState, type FormEvent } from "react";

import {
  errorMessage,
  listLabs,
  readClass,
  type ClassSummary,
  type LabSummary,
  type Page,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, Title } from "./ui.js";

const labels = {
  draft: "Bản nháp",
  open: "Đang nhận bài",
  closed: "Hết hạn",
  published: "Đã công bố điểm",
};

export function ClassLabsPage({
  classId,
  session,
}: {
  classId: string;
  session: Session;
}) {
  const [entry, setEntry] = useState<ClassSummary>();
  const [result, setResult] = useState<Page<LabSummary>>();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [status, setStatus] = useState<LabSummary["status"] | "">("");
  const [due, setDue] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      readClass(session.token, classId, controller.signal),
      listLabs(
        session.token,
        classId,
        {
          q: term,
          ...(status ? { status } : {}),
          ...(cursor ? { cursor } : {}),
          ...(due
            ? { dueBefore: new Date(due + "T23:59:59").toISOString() }
            : {}),
        },
        controller.signal,
      ),
    ]).then(
      ([nextClass, next]) => {
        if (controller.signal.aborted) return;
        setEntry(nextClass);
        setResult(next);
        setProblem("");
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setProblem(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [classId, session.token, term, status, due, cursor, retry]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCursor(null);
    setTerm(q.trim());
  }

  return (
    <main className="narrow stack">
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
      </form>
      <div className="actions">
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
      {!result && !problem && <p role="status">Đang tải lab…</p>}
      {result?.items.length === 0 && <p>Chưa có lab phù hợp.</p>}
      {result && result.items.length > 0 && (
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
                </td>
                <td>{lab.deadline ? formatTime(lab.deadline) : "Chưa đặt"}</td>
                <td>{labels[lab.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result?.nextCursor && (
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
