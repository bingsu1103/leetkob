import { useEffect, useState } from "react";

import {
  downloadGradebook,
  errorMessage,
  listGradebook,
  listLabs,
  type GradeRow,
  type LabSummary,
  type Page,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, points, Title } from "./ui.js";

export function GradebookPage({
  classId,
  session,
}: {
  classId: string;
  session: Session;
}) {
  const [data, setData] = useState<Page<GradeRow & { studentName: string }>>();
  const [labs, setLabs] = useState<LabSummary[]>([]);
  const [filter, setFilter] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void listLabs(
      session.token,
      classId,
      { status: "published" },
      controller.signal,
    ).then(
      ({ items }) => {
        if (!controller.signal.aborted) setLabs(items);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [session.token, classId]);

  useEffect(() => {
    const controller = new AbortController();
    void listGradebook(
      session.token,
      classId,
      filter || undefined,
      cursor,
      controller.signal,
    ).then(
      (page) => {
        if (!controller.signal.aborted) {
          setData(page);
          setProblem("");
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setProblem(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [session.token, classId, filter, cursor]);

  async function download() {
    setSending(true);
    setProblem("");
    try {
      const blob = await downloadGradebook(
        session.token,
        classId,
        filter || undefined,
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "leetkob-gradebook.csv";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (failure) {
      setProblem(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="narrow stack">
      <Title>Sổ điểm</Title>
      <a href={`#/classes/${encodeURIComponent(classId)}`}>Về lớp</a>
      <div className="actions">
        <label>
          Lab{" "}
          <select
            value={filter}
            onChange={(event) => {
              setCursor(null);
              setFilter(event.target.value);
            }}
          >
            <option value="">Tất cả lab đã công bố</option>
            {labs.map((lab) => (
              <option key={lab.id} value={lab.id}>
                {lab.title}
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary"
          disabled={sending}
          onClick={() => {
            void download();
          }}
        >
          Tải CSV
        </button>
      </div>
      {problem && <ErrorText>{problem}</ErrorText>}
      {!data && !problem && <p role="status">Đang tải sổ điểm…</p>}
      {data?.items.length === 0 && <p>Chưa có điểm được công bố.</p>}
      {data && data.items.length > 0 && (
        <table className="data-table">
          <thead>
            <tr>
              <th>Sinh viên</th>
              <th>Lab</th>
              <th>Điểm</th>
              <th>Ngày công bố</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((row) => (
              <tr key={row.submissionId}>
                <td>{row.studentName}</td>
                <td>{row.title}</td>
                <td>{points(row.score)}/10</td>
                <td>{formatTime(row.publishedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="actions">
        {cursor && (
          <button className="plain" onClick={() => setCursor(null)}>
            Trang đầu
          </button>
        )}
        {data?.nextCursor && (
          <button className="plain" onClick={() => setCursor(data.nextCursor)}>
            Trang tiếp
          </button>
        )}
      </div>
    </main>
  );
}
