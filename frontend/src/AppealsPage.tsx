import { useEffect, useState, type FormEvent } from "react";

import {
  ApiError,
  errorMessage,
  listAppeals,
  listClasses,
  readAppeal,
  resolveAppeal,
  type Appeal,
  type ClassSummary,
  type Page,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, points, Title } from "./ui.js";

const labels = { pending: "Đang chờ", accepted: "Chấp nhận", rejected: "Bác" };

export function AppealsPage({
  session,
  classId,
}: {
  session: Session;
  classId?: string | undefined;
}) {
  const [data, setData] = useState<Page<Appeal>>();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<Appeal["state"] | "all">("all");
  const [problem, setProblem] = useState("");
  const hasScope = session.role === "student" || Boolean(classId);
  useEffect(() => {
    const controller = new AbortController();
    if (hasScope) {
      void listAppeals(session.token, classId, cursor, controller.signal).then(
        (next) => {
          if (!controller.signal.aborted) {
            setData(next);
            setProblem("");
          }
        },
        (failure: unknown) => {
          if (!controller.signal.aborted) setProblem(errorMessage(failure));
        },
      );
    } else {
      void listClasses(session.token, undefined, controller.signal).then(
        ({ items }) => {
          if (!controller.signal.aborted) setClasses(items);
        },
        (failure: unknown) => {
          if (!controller.signal.aborted) setProblem(errorMessage(failure));
        },
      );
    }
    return () => controller.abort();
  }, [session.token, classId, cursor, hasScope]);

  return (
    <main className="narrow stack">
      <Title>
        {session.role === "student" ? "Khiếu nại của tôi" : "Hộp thư khiếu nại"}
      </Title>
      {problem && <ErrorText>{problem}</ErrorText>}
      {hasScope ? (
        <>
          <label>
            Trạng thái{" "}
            <select
              value={state}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === "all" ||
                  value === "pending" ||
                  value === "accepted" ||
                  value === "rejected"
                )
                  setState(value);
              }}
            >
              <option value="all">Tất cả</option>
              {Object.entries(labels).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {!data && !problem && <p role="status">Đang tải khiếu nại…</p>}
          {data &&
            !data.items.some(
              (item) => state === "all" || item.state === state,
            ) && <p>Chưa có khiếu nại phù hợp.</p>}
          {data && (
            <ul className="recent">
              {data.items
                .filter((item) => state === "all" || item.state === state)
                .map((item) => (
                  <li key={item.id}>
                    <a href={`#/appeals/${encodeURIComponent(item.id)}`}>
                      {item.deduction.description}
                    </a>{" "}
                    · {labels[item.state]} · {formatTime(item.filedAt)}
                  </li>
                ))}
            </ul>
          )}
          <div className="actions">
            {cursor && (
              <button className="plain" onClick={() => setCursor(null)}>
                Trang đầu
              </button>
            )}
            {data?.nextCursor && (
              <button
                className="plain"
                onClick={() => setCursor(data.nextCursor)}
              >
                Trang tiếp
              </button>
            )}
          </div>
        </>
      ) : (
        <ul className="recent">
          {classes.map((entry) => (
            <li key={entry.id}>
              <a href={`#/classes/${encodeURIComponent(entry.id)}/appeals`}>
                {entry.name}
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

const isMissing = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

export function AppealDetailPage({
  session,
  id,
}: {
  session: Session;
  id: string;
}) {
  const [entry, setEntry] = useState<Appeal>();
  const [reason, setReason] = useState("");
  const [decision, setDecision] = useState<"accepted" | "rejected">();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const next = await readAppeal(session.token, id, controller.signal);
        if (controller.signal.aborted) return;
        setEntry(next);
        setProblem("");
        // A TA works on the version they opened. Only a student waits here.
        if (session.role !== "student" || next.state !== "pending") return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setProblem(errorMessage(error));
        if (session.role !== "student" || isMissing(error)) return;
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
  }, [session.token, session.role, id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!entry || !decision || !reason.trim() || busy) return;
    setBusy(true);
    setProblem("");
    try {
      setEntry(
        await resolveAppeal(
          session.token,
          id,
          entry.version,
          decision,
          reason.trim(),
        ),
      );
    } catch (failure) {
      setProblem(errorMessage(failure));
      if (failure instanceof ApiError && failure.status === 409) {
        const current = await readAppeal(session.token, id).catch(
          () => undefined,
        );
        if (current) setEntry(current);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="narrow stack">
      <Title>Chi tiết khiếu nại</Title>
      <a
        href={
          entry && session.role === "ta"
            ? `#/classes/${encodeURIComponent(entry.classId)}/appeals`
            : "#/appeals"
        }
      >
        Về danh sách
      </a>
      {problem && <ErrorText>{problem}</ErrorText>}
      {!entry && !problem && <p role="status">Đang tải khiếu nại…</p>}
      {entry && (
        <>
          <h2>{entry.deduction.description}</h2>
          <p>
            {labels[entry.state]} · Gửi lúc {formatTime(entry.filedAt)}
          </p>
          <section className="stack">
            <h3>Lý do sinh viên</h3>
            <p>{entry.reason}</p>
          </section>
          <section className="stack">
            <h3>Bằng chứng khoản trừ</h3>
            <p>{entry.deduction.reason}</p>
            {entry.deduction.evidence.map(({ line, text }) => (
              <code className="block" key={line}>
                {line}: {text}
              </code>
            ))}
          </section>
          {entry.decision && (
            <section className="stack">
              <h3>Quyết định của trợ giảng</h3>
              {entry.decision.decidedBy && entry.decision.decidedAt && (
                <p>
                  Người xử lý <strong>{entry.decision.decidedBy}</strong> ·{" "}
                  <time dateTime={entry.decision.decidedAt}>
                    {formatTime(entry.decision.decidedAt)}
                  </time>
                </p>
              )}
              <p>{entry.decision.reason}</p>
              <p>
                Điểm {points(entry.decision.previousScore)}/10 →{" "}
                {points(entry.decision.score)}/10
              </p>
            </section>
          )}
          {session.role === "ta" && entry.state === "pending" && (
            <form
              className="stack"
              onSubmit={(event) => {
                void submit(event);
              }}
            >
              <h3>Xử lý khiếu nại</h3>
              <div className="stack">
                <label htmlFor="appeal-decision">Quyết định</label>
                <select
                  id="appeal-decision"
                  value={decision ?? ""}
                  required
                  onChange={(event) => {
                    const value = event.target.value;
                    setDecision(
                      value === "accepted" || value === "rejected"
                        ? value
                        : undefined,
                    );
                  }}
                >
                  <option value="">Chọn quyết định</option>
                  <option value="accepted">Chấp nhận</option>
                  <option value="rejected">Bác</option>
                </select>
              </div>
              <label>
                Lý do quyết định{" "}
                <textarea
                  required
                  rows={4}
                  maxLength={2000}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  className="primary"
                  disabled={busy || !decision || !reason.trim()}
                >
                  Lưu quyết định
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </main>
  );
}
