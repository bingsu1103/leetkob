import { useEffect, useState, type FormEvent } from "react";

import {
  errorMessage,
  fileAppeal,
  listClasses,
  listMyGrades,
  type ClassSummary,
  type StudentGrade,
  type Page,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, points, Title } from "./ui.js";

function DeductionDetails({
  grade,
  token,
}: {
  grade: StudentGrade;
  token: string;
}) {
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const [filed, setFiled] = useState<Record<string, string>>({});
  const appeals = new Map(Object.entries({ ...grade.appeals, ...filed }));
  // An accepted appeal removes its deduction but stays readable.
  const removed = [...appeals].filter(
    ([constraint]) =>
      !grade.deductions.some((entry) => entry.constraint === constraint),
  );
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const deadline = new Date(
    Date.parse(grade.publishedAt) + 168 * 60 * 60_000,
  ).toISOString();

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !reason.trim()) return;
    setPending(true);
    setProblem("");
    void fileAppeal(token, grade.submissionId, selected, reason.trim())
      .then(
        (result) => {
          setFiled((previous) => ({ ...previous, [selected]: result.id }));
          setSelected("");
          setReason("");
        },
        (failure: unknown) => setProblem(errorMessage(failure)),
      )
      .finally(() => setPending(false));
  }

  return (
    <div className="stack">
      {grade.deductions.length === 0 && <p>Không có khoản trừ đang áp dụng.</p>}
      {grade.deductions.map((deduction) => {
        const appealId = appeals.get(deduction.constraint);
        return (
          <section className="stack" key={deduction.constraint}>
            <h3>
              {deduction.description} · −{points(deduction.deduction)}
            </h3>
            <p>{deduction.reason}</p>
            {deduction.evidence.map(({ line, text }) => (
              <code className="block" key={line}>
                {line}: {text}
              </code>
            ))}
            {appealId ? (
              <a href={`#/appeals/${encodeURIComponent(appealId)}`}>
                Đã gửi khiếu nại
              </a>
            ) : (
              Date.now() < Date.parse(deadline) && (
                <div className="actions">
                  <button
                    type="button"
                    className="plain"
                    disabled={pending}
                    onClick={() => {
                      setSelected(deduction.constraint);
                      setProblem("");
                      setReason("");
                    }}
                  >
                    Khiếu nại khoản trừ
                  </button>
                </div>
              )
            )}
            {selected === deduction.constraint && (
              <form className="stack" onSubmit={send}>
                <p>Hạn khiếu nại {formatTime(deadline)}</p>
                <label>
                  Lý do khiếu nại
                  <textarea
                    required
                    maxLength={2000}
                    rows={3}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
                {problem && <ErrorText>{problem}</ErrorText>}
                <div className="actions">
                  <button
                    className="primary"
                    disabled={pending || !reason.trim()}
                  >
                    Gửi khiếu nại
                  </button>
                  <button
                    type="button"
                    className="plain"
                    disabled={pending}
                    onClick={() => setSelected("")}
                  >
                    Hủy
                  </button>
                </div>
              </form>
            )}
          </section>
        );
      })}
      {removed.map(([constraint, appealId]) => (
        <a key={constraint} href={`#/appeals/${encodeURIComponent(appealId)}`}>
          Khoản trừ đã gỡ, xem khiếu nại
        </a>
      ))}
      {grade.history.length > 1 && (
        <section className="stack">
          <h3>Lịch sử điểm</h3>
          <ul>
            {grade.history.slice(1).map((entry) => (
              <li key={entry.revision}>
                {points(entry.previousScore ?? grade.score)} →{" "}
                {points(entry.score)} · {entry.reason} ·{" "}
                {formatTime(entry.decidedAt)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function MyGradesPage({ session }: { session: Session }) {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classId, setClass] = useState("");
  const [data, setData] = useState<Page<StudentGrade>>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void listClasses(session.token, undefined, controller.signal).then(
      ({ items }) => {
        if (!controller.signal.aborted) setClasses(items);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [session.token]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const page = await listMyGrades(
          session.token,
          classId || undefined,
          cursor,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setData(page);
        setProblem("");
      } catch (failure) {
        if (controller.signal.aborted) return;
        setProblem(errorMessage(failure));
      }
      timer = setTimeout(() => {
        void poll();
      }, 5000);
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [session.token, classId, cursor]);

  return (
    <main className="narrow stack">
      <Title>Điểm của tôi</Title>
      <label>
        Lớp{" "}
        <select
          value={classId}
          onChange={(event) => {
            setCursor(null);
            setClass(event.target.value);
          }}
        >
          <option value="">Tất cả lớp</option>
          {classes.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      {problem && <ErrorText>{problem}</ErrorText>}
      {!data && !problem && <p role="status">Đang tải điểm…</p>}
      {data?.items.length === 0 && <p>Chưa có điểm được công bố.</p>}
      {data?.items.map((grade) => (
        <details className="stack" key={grade.submissionId}>
          <summary>
            {grade.title} · <strong>{points(grade.score)}/10</strong>
          </summary>
          <p className="soft">Công bố lúc {formatTime(grade.publishedAt)}</p>
          <DeductionDetails grade={grade} token={session.token} />
        </details>
      ))}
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
