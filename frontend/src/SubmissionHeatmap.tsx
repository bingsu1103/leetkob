import { useEffect, useRef, useMemo, useState } from "react";
import { listMySubmissions, type MySubmissionSummary } from "./api.js";
import { activity } from "./activity.js";

type History = { items: MySubmissionSummary[]; now: Date };

export function SubmissionHeatmap({ token }: { token: string }) {
  const [result, setResult] = useState<History | "failed">();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const items: MySubmissionSummary[] = [];
      let cursor: string | null = null;
      do {
        const page = await listMySubmissions(
          token,
          cursor ? { cursor } : {},
          controller.signal,
        );
        if (controller.signal.aborted) return;
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      setResult({ items, now: new Date() });
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setResult("failed");
    });
    return () => controller.abort();
  }, [token, attempt]);
  return (
    <section className="activity-card" aria-label="Hoạt động nộp bài">
      {!result ? (
        <p role="status">Đang tải lịch nộp bài…</p>
      ) : result === "failed" ? (
        <p role="alert">
          Không tải được lịch nộp bài.{" "}
          <button
            onClick={() => {
              setResult(undefined);
              retry(attempt + 1);
            }}
          >
            Thử lại
          </button>
        </p>
      ) : (
        <Calendar history={result} />
      )}
    </section>
  );
}

function Calendar({ history }: { history: History }) {
  const [months, setMonths] = useState(3);
  const data = useMemo(
    () => activity(history.items, months, history.now),
    [history, months],
  );
  return (
    <>
      <div className="activity-heading">
        <h2>Hoạt động nộp bài</h2>
        <select
          aria-label="Khoảng thời gian"
          value={months}
          onChange={(e) => setMonths(Number(e.target.value))}
        >
          {[3, 6, 12].map((n) => (
            <option key={n} value={n}>
              {n} tháng qua
            </option>
          ))}
        </select>
      </div>
      <dl className="activity-totals">
        <div>
          <dt>Lần nộp</dt>
          <dd>{data.total}</dd>
        </div>
        <div>
          <dt>Ngày có nộp</dt>
          <dd>{data.active}</dd>
        </div>
        <div>
          <dt>Chuỗi hiện tại</dt>
          <dd>
            {data.streak} <small>ngày</small>
          </dd>
        </div>
        <div>
          <dt>Chuỗi dài nhất</dt>
          <dd>
            {data.longest} <small>ngày</small>
          </dd>
        </div>
      </dl>
      {!data.total && <p>Chưa có bài nộp trong khoảng này.</p>}
      <DayGrid key={months} days={data.days} offset={data.offset} />
      {data.missing > 0 && (
        <p>Bỏ qua {data.missing} lần nộp thiếu thời gian hợp lệ.</p>
      )}
    </>
  );
}

function DayGrid({
  days,
  offset,
}: Pick<ReturnType<typeof activity>, "days" | "offset">) {
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroll.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const [selected, select] = useState(days.length - 1);
  const [focus, setFocus] = useState(days.length - 1);
  const labels = days.map(
    ({ key, count }) =>
      key.split("-").reverse().join("/") + " · " + count + " lần nộp",
  );
  const columns = Math.ceil((offset + days.length) / 7);
  return (
    <>
      <div className="activity-chart">
        <div className="activity-week" aria-hidden="true">
          {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="activity-scroll" ref={scroll}>
          <div
            className="activity-days"
            style={{
              gridTemplateColumns: "repeat(" + columns + ",minmax(20px,1fr))",
            }}
          >
            {days.map(({ key }, i) => {
              const column = Math.floor((i + offset) / 7) + 1;
              return key.endsWith("-01") && column < columns ? (
                <span
                  key={"month-" + key}
                  aria-hidden="true"
                  style={{ gridColumn: column, gridRow: 1 }}
                >
                  Th {Number(key.slice(5, 7))}
                </span>
              ) : null;
            })}
            {days.map(({ key, count }, i) => {
              const column = Math.floor((i + offset) / 7) + 1;
              return (
                <button
                  key={key}
                  type="button"
                  tabIndex={focus === i ? 0 : -1}
                  aria-label={labels[i]}
                  data-level={
                    count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : 3
                  }
                  style={{
                    gridColumn: column,
                    gridRow: ((i + offset) % 7) + 2,
                  }}
                  onMouseEnter={() => select(i)}
                  onClick={() => select(i)}
                  onFocus={() => {
                    select(i);
                    setFocus(i);
                  }}
                  onKeyDown={(e) => {
                    const delta: Record<string, number> = {
                      ArrowLeft: -7,
                      ArrowRight: 7,
                      ArrowDown: 1,
                      ArrowUp: -1,
                      Home: -i,
                      End: days.length - 1 - i,
                    };
                    const move = delta[e.key];
                    if (move === undefined) return;
                    e.preventDefault();
                    const buttons =
                      e.currentTarget.parentElement?.querySelectorAll("button");
                    buttons?.[i + move]?.focus();
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
      <div className="activity-heading">
        <span>{labels[selected]} (giờ Việt Nam)</span>
        <div className="activity-legend">
          {["0", "1–2", "3–5", "6+"].map((text, index) => (
            <span key={text}>
              <i data-level={index} />
              {text}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
