import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  ApiError,
  errorMessage,
  readOperationEvents,
  readOperationReports,
  readOperations,
  type OperationReportMap,
  type OperationsOverview,
} from "./api.js";
import { canReadOperations, sessionScope, type Session } from "./session.js";
import { ErrorText, formatTime, Title } from "./ui.js";

const accessDenied = "Bạn không có quyền xem dữ liệu vận hành.";
const amount = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "USD",
  currencyDisplay: "code",
  maximumFractionDigits: 6,
});

export function operationUsd(value: number) {
  return amount.format(value);
}

export function operationMillis(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toLocaleString("vi-VN")} ms`
    : "Chưa đo";
}

export function OperationTime({ value }: { value: string }) {
  return <time dateTime={value}>{formatTime(value)}</time>;
}

interface OperationState<T> {
  scope: string;
  pending: boolean;
  data?: T;
  error?: string;
  denied?: boolean;
}

export function useOperationRequest<T>(
  session: Session,
  read: (token: string, signal: AbortSignal) => Promise<T>,
  {
    enabled = canReadOperations(session),
    resource = "",
    interval,
  }: {
    enabled?: boolean;
    resource?: string;
    // A function chooses from the latest data whether to read again.
    interval?: number | ((data: T) => number | undefined);
  } = {},
) {
  const scope = JSON.stringify([sessionScope(session), resource]);
  const [state, setState] = useState<OperationState<T>>();
  const [attempt, setAttempt] = useState(0);
  const { token } = session;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
      let denied = false;
      let delay = typeof interval === "number" ? interval : undefined;
      setState((previous) =>
        previous?.scope === scope
          ? { ...previous, pending: true }
          : { scope, pending: true },
      );
      try {
        const data = await read(token, signal);
        if (!signal.aborted) setState({ scope, pending: false, data });
        if (typeof interval === "function") delay = interval(data);
      } catch (failure) {
        if (signal.aborted) return;
        denied =
          failure instanceof ApiError &&
          (failure.status === 401 || failure.status === 403);
        const error = denied ? accessDenied : errorMessage(failure);
        setState((previous) => ({
          ...(previous?.scope === scope && !denied ? previous : {}),
          scope,
          pending: false,
          error,
          denied,
        }));
      }
      if (delay !== undefined && !denied && !signal.aborted) {
        timer = setTimeout(() => {
          void refresh();
        }, delay);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt, enabled, interval, read, scope, token]);

  return {
    state: enabled && state?.scope === scope ? state : undefined,
    refresh: () => setAttempt((previous) => previous + 1),
  };
}

export function OperationsNavigation() {
  return (
    <nav className="actions" aria-label="Dữ liệu vận hành">
      <a href="#/ops/metrics">Bảng số liệu</a>
      <a href="#/ops">Tổng quan</a>
      <a href="#/ops/budget">Ngân sách lab</a>
      <a href="#/ops/load-reports">Thử tải</a>
      <a href="#/ops/eval-reports">Đánh giá checker</a>
      <a href="#/ops/recovery">Sao lưu và phục hồi</a>
    </nav>
  );
}

export function OperationsDenied({ title }: { title: string }) {
  return (
    <main className="narrow stack">
      <Title>{title}</Title>
      <ErrorText>{accessDenied}</ErrorText>
    </main>
  );
}

export function OperationRequestFeedback<T>({
  state,
  retry,
}: {
  state: OperationState<T> | undefined;
  retry: () => void;
}) {
  return (
    <>
      {(!state || state.pending) && (
        <p role="status">
          {state?.data ? "Đang cập nhật…" : "Đang tải dữ liệu…"}
        </p>
      )}
      {state?.error && (
        <>
          <ErrorText>
            {state.data ? `Dữ liệu có thể đã cũ. ${state.error}` : state.error}
          </ErrorText>
          {!state.denied && (
            <button
              className="plain"
              type="button"
              onClick={retry}
              disabled={state.pending}
            >
              Thử lại
            </button>
          )}
        </>
      )}
    </>
  );
}

export function OperationReports<K extends keyof OperationReportMap>({
  session,
  kind,
  title,
  children,
}: {
  session: Session;
  kind: K;
  title: string;
  children: (items: OperationReportMap[K][]) => ReactNode;
}) {
  const read = useCallback(
    (token: string, signal: AbortSignal) =>
      readOperationReports(token, kind, signal),
    [kind],
  );
  const { state, refresh } = useOperationRequest(session, read, {
    resource: kind,
  });
  if (!canReadOperations(session)) return <OperationsDenied title={title} />;

  return (
    <main className="narrow stack">
      <Title>{title}</Title>
      <OperationsNavigation />
      <OperationRequestFeedback state={state} retry={refresh} />
      {state?.data &&
        (state.data.items.length > 0 ? (
          children(state.data.items)
        ) : (
          <p>Chưa có báo cáo.</p>
        ))}
    </main>
  );
}

function QueueOverview({ data }: { data: OperationsOverview }) {
  return (
    <>
      <dl>
        <dt>Dữ liệu ghi nhận</dt>
        <dd>
          <OperationTime value={data.observedAt} />
        </dd>
        <dt>Bài đang chờ</dt>
        <dd>{data.queueDepth}</dd>
        <dt>Chờ lâu nhất</dt>
        <dd>{operationMillis(data.oldestQueuedMs)}</dd>
        <dt>Lượt chấm lại</dt>
        <dd>{data.retries}</dd>
        <dt>Lỗi hạ tầng chấm</dt>
        <dd>{data.judgeErrors}</dd>
        <dt>Chi phí nhà cung cấp</dt>
        <dd>{operationUsd(data.providerSpend)}</dd>
      </dl>
      {data.alerts.length > 0 && (
        <ul className="stack" aria-label="Cảnh báo vận hành">
          {data.alerts.map((line) => (
            <li className="error" key={line}>
              {line}
            </li>
          ))}
        </ul>
      )}
      <section className="stack" aria-label="Worker">
        <h2>Worker</h2>
        {data.workers.length ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>Worker</th>
                <th>Trạng thái</th>
                <th>Tín hiệu gần nhất</th>
              </tr>
            </thead>
            <tbody>
              {data.workers.map((worker) => (
                <tr key={worker.id}>
                  <th scope="row">{worker.id}</th>
                  <td>{worker.active ? "Đang hoạt động" : "Mất tín hiệu"}</td>
                  <td>
                    <OperationTime value={worker.lastSeen} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Chưa nhận được tín hiệu worker.</p>
        )}
      </section>
    </>
  );
}

function EventStream({ session }: { session: Session }) {
  const [trace, setTrace] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const read = useCallback(
    (token: string, signal: AbortSignal) =>
      readOperationEvents(token, trace, signal),
    [trace],
  );
  const { state, refresh } = useOperationRequest(session, read, {
    resource: trace ?? "",
  });

  function filter(next?: string) {
    setTrace(next);
    heading.current?.focus();
  }

  return (
    <section
      className="stack"
      id="ops-event-stream"
      aria-labelledby="ops-event-heading"
    >
      <h2 id="ops-event-heading" ref={heading} tabIndex={-1}>
        Nhật ký chấm
      </h2>
      {trace && (
        <div className="actions">
          <p role="status">Đang lọc trace {trace}</p>
          <button className="plain" type="button" onClick={() => filter()}>
            Xóa bộ lọc trace
          </button>
        </div>
      )}
      <OperationRequestFeedback state={state} retry={refresh} />
      {state?.data &&
        (state.data.items.length === 0 ? (
          <p>Chưa có sự kiện phù hợp.</p>
        ) : (
          <ul className="stack">
            {state.data.items.map((event, index) => (
              <li
                key={JSON.stringify([
                  event.traceId,
                  event.occurredAt,
                  event.kind,
                  index,
                ])}
              >
                <div className="actions">
                  <strong>{event.kind}</strong>
                  <OperationTime value={event.occurredAt} />
                  <span>{operationMillis(event.durationMs)}</span>
                  {event.requestId && (
                    <code className="statement">{event.requestId}</code>
                  )}
                  {trace ? (
                    <code className="statement">{event.traceId}</code>
                  ) : (
                    <button
                      className="plain"
                      type="button"
                      onClick={() => filter(event.traceId)}
                    >
                      <span className="statement">Trace {event.traceId}</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}

export function OperationsPage({ session }: { session: Session }) {
  const [showEvents, setShowEvents] = useState(false);
  const { state, refresh } = useOperationRequest(session, readOperations, {
    interval: 10_000,
  });
  const title = "Tổng quan vận hành";
  if (!canReadOperations(session)) return <OperationsDenied title={title} />;

  return (
    <main className="narrow stack">
      <Title>{title}</Title>
      <OperationsNavigation />
      <OperationRequestFeedback state={state} retry={refresh} />
      {state?.data && <QueueOverview data={state.data} />}
      {!state?.denied && (
        <>
          <button
            className="plain"
            type="button"
            aria-expanded={showEvents}
            aria-controls="ops-event-stream"
            onClick={() => setShowEvents(!showEvents)}
          >
            Sự kiện chấm
          </button>
          {showEvents && <EventStream session={session} />}
        </>
      )}
    </main>
  );
}
