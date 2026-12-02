import { useEffect, useState, type FormEvent } from "react";

import {
  errorMessage,
  listClasses,
  readCalendar,
  type ClassSummary,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

type CalendarItems = Awaited<ReturnType<typeof readCalendar>>["items"];

const vietnamDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});
const vietnamTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});
const dayMs = 24 * 60 * 60 * 1000;

function dateInput(date: Date) {
  const values = new Map(
    vietnamDate.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function dateRange(from: string, to: string) {
  return {
    from: new Date(`${from}T00:00:00+07:00`).toISOString(),
    to: new Date(Date.parse(`${to}T00:00:00+07:00`) + dayMs).toISOString(),
  };
}

export function CalendarPage({ session }: { session: Session }) {
  const [start, setStart] = useState(() => dateInput(new Date()));
  const [end, setEnd] = useState(() =>
    dateInput(new Date(Date.now() + 30 * dayMs)),
  );
  const [range, setRange] = useState(() => dateRange(start, end));
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classId, setClassId] = useState("");
  const [items, setItems] = useState<CalendarItems>();
  const [error, setError] = useState("");
  const [classError, setClassError] = useState("");
  const [rangeError, setRangeError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadClasses() {
      const all: ClassSummary[] = [];
      let cursor: string | null = null;
      do {
        const page = await listClasses(
          session.token,
          undefined,
          controller.signal,
          cursor,
        );
        all.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && !controller.signal.aborted);
      if (!controller.signal.aborted) setClasses(all);
    }
    void loadClasses().catch((reason: unknown) => {
      if (!controller.signal.aborted) setClassError(errorMessage(reason));
    });
    return () => controller.abort();
  }, [session.token, session.accountId]);

  useEffect(() => {
    const controller = new AbortController();
    void readCalendar(
      session.token,
      { ...range, ...(classId ? { classId } : {}) },
      controller.signal,
    ).then(
      (page) => {
        if (!controller.signal.aborted) setItems(page.items);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(reason));
      },
    );
    return () => controller.abort();
  }, [session.token, session.accountId, classId, range, attempt]);

  function resetResults() {
    setItems(undefined);
    setError("");
  }

  function updateRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!start || !end || end < start) {
      setRangeError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }
    setRangeError("");
    resetResults();
    setRange(dateRange(start, end));
  }

  return (
    <main className="narrow stack">
      <Title>Lịch của tôi</Title>
      <form className="actions" onSubmit={updateRange}>
        <label>
          Từ ngày{" "}
          <input
            type="date"
            required
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <label>
          Đến ngày{" "}
          <input
            type="date"
            required
            min={start}
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </label>
        <button className="primary" type="submit">
          Xem lịch
        </button>
      </form>
      <label>
        Lớp
        <select
          value={classId}
          onChange={(event) => {
            resetResults();
            setClassId(event.target.value);
          }}
        >
          <option value="">Tất cả lớp</option>
          {classes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      {classError && <ErrorText>{classError}</ErrorText>}
      {rangeError && <ErrorText>{rangeError}</ErrorText>}
      {error ? (
        <>
          <ErrorText>{error}</ErrorText>
          <button
            className="plain"
            onClick={() => {
              resetResults();
              setAttempt((value) => value + 1);
            }}
          >
            Thử lại
          </button>
        </>
      ) : !items ? (
        <p role="status">Đang tải lịch…</p>
      ) : items.length === 0 ? (
        <p>Không có mốc trong khoảng ngày này.</p>
      ) : (
        <ul className="stack">
          {items.map((item) => (
            <li key={item.id}>
              <strong>
                {item.kind === "lab-deadline" ? "Hạn nộp bài" : "Hạn khiếu nại"}
              </strong>
              <a
                className="block"
                href={`#/labs/${encodeURIComponent(item.labId)}`}
              >
                {item.title}
              </a>
              <span className="soft block">
                {classes.find((entry) => entry.id === item.classId)?.name ??
                  item.classId}
              </span>
              <time dateTime={item.dueAt}>
                {vietnamTime.format(new Date(item.dueAt))}
              </time>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
