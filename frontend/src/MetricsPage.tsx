import { useCallback, useState, type FormEvent } from "react";

import {
  readOperationAlerts,
  readOperationEvents,
  readOperationMetrics,
  readOperations,
  type OperationAlerts,
  type OperationsMetrics,
  type OperationsOverview,
} from "./api.js";
import {
  OperationRequestFeedback,
  operationMillis,
  OperationsDenied,
  OperationsNavigation,
  operationUsd,
  useOperationRequest,
} from "./OperationsPage.js";
import { RequestChart } from "./RequestChart.js";
import { canReadOperations, type Session } from "./session.js";
import { Title } from "./ui.js";

const REFRESH_MS = 10_000;
const windows = [
  [15, "15 phút"],
  [60, "1 giờ"],
  [360, "6 giờ"],
  [1440, "24 giờ"],
] as const;

const percent = (value: number | null) =>
  value === null
    ? "Chưa có dữ liệu"
    : value.toLocaleString("vi-VN", {
        style: "percent",
        maximumFractionDigits: 1,
      });
// Seconds matter here: these times are matched against the JSON logs.
function ExactTime({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString("vi-VN", {
        dateStyle: "short",
        timeStyle: "medium",
      })}
    </time>
  );
}

const waited = (value: number | null) =>
  value === null
    ? operationMillis(value)
    : `${Math.round(value / 1000).toLocaleString("vi-VN")} giây`;
const traceLink = (id: string) =>
  `#/ops/metrics?trace=${encodeURIComponent(id)}`;

function Stats({
  title,
  items,
}: {
  title: string;
  items: [string, string | number][];
}) {
  return (
    <section className="stack" aria-label={title}>
      <h2>{title}</h2>
      <dl className="stats">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Alerts({ data }: { data: OperationAlerts }) {
  const { slo, items } = data;
  return (
    <section className="stack" aria-label="SLO và cảnh báo">
      <h2>SLO và cảnh báo</h2>
      <p>
        Mục tiêu: {percent(slo.objective)} bài có kết quả trong{" "}
        {slo.verdictWithinMs / 1000} giây. Hiện tại:{" "}
        <strong>{percent(slo.ratio)}</strong> ({slo.met}/{slo.accepted} bài nhận
        từ 16 đến 1 phút trước).
      </p>
      {items.length === 0 ? (
        <p>Chưa có cảnh báo nào.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Cảnh báo</th>
                <th>Trạng thái</th>
                <th>Bắt đầu</th>
                <th>Kết thúc</th>
                <th>Đạt</th>
                <th>Trace liên quan</th>
              </tr>
            </thead>
            <tbody>
              {items.map((alert) => (
                <tr key={alert.id}>
                  <th scope="row">#{alert.id}</th>
                  <td className={alert.resolvedAt ? undefined : "error"}>
                    {alert.resolvedAt ? "Đã hết" : "Đang mở"}
                  </td>
                  <td>
                    <ExactTime value={alert.firedAt} />
                  </td>
                  <td>
                    {alert.resolvedAt ? (
                      <ExactTime value={alert.resolvedAt} />
                    ) : (
                      "Chưa"
                    )}
                  </td>
                  <td>
                    {alert.met}/{alert.accepted}
                  </td>
                  <td>
                    {alert.traceIds.slice(0, 3).map((id) => (
                      <a key={id} href={traceLink(id)}>
                        {id}
                      </a>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Labs({ data }: { data: OperationsMetrics["labs"] }) {
  return (
    <section className="stack" aria-label="Theo lab">
      <h2>Theo lab</h2>
      {data.length === 0 ? (
        <p>Không có bài nộp trong khoảng này.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lab</th>
                <th>Nhận / SV</th>
                <th>Có kết quả</th>
                <th>Trùng bài / kết quả</th>
                <th>Reclaim</th>
                <th>Cạn hàng đợi</th>
                <th>Bài qua model</th>
                <th>Chi phí lần chạy</th>
                <th>Tổng đã chi / giữ chỗ / giới hạn</th>
              </tr>
            </thead>
            <tbody>
              {data.map((lab) => (
                <tr key={lab.labId}>
                  <th scope="row">{lab.labId}</th>
                  <td>
                    {lab.accepted} / {lab.students}
                  </td>
                  <td>{lab.final}</td>
                  <td>
                    {lab.duplicateSubmissions} / {lab.duplicateFinals}
                  </td>
                  <td>{lab.reclaims}</td>
                  <td>
                    {lab.drainMs === null ? "Chưa xong" : waited(lab.drainMs)}
                  </td>
                  <td>
                    {lab.modelSubmissions} ({lab.modelCalls} lượt)
                  </td>
                  <td>{operationUsd(lab.runCostUsd)}</td>
                  <td>
                    {operationUsd(lab.spent)} / {operationUsd(lab.reserved)} /{" "}
                    {operationUsd(lab.cap)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Figures({
  data,
  overview,
}: {
  data: OperationsMetrics;
  overview: OperationsOverview | undefined;
}) {
  const { requests, judging, model, semantic } = data;
  const share = (count: number) =>
    requests.total === 0
      ? String(count)
      : `${count} (${percent(count / requests.total)})`;
  return (
    <>
      {overview && (
        <Stats
          title="Hàng đợi"
          items={[
            ["Bài đang chờ", overview.queueDepth],
            ["Chờ lâu nhất", waited(overview.oldestQueuedMs)],
            [
              "Worker hoạt động",
              overview.workers.filter(({ active }) => active).length,
            ],
          ]}
        />
      )}
      <Stats
        title="HTTP"
        items={[
          ["Tổng yêu cầu", requests.total],
          ["Lỗi phía gọi", share(requests.clientErrors)],
          ["Lỗi máy chủ", share(requests.serverErrors)],
        ]}
      />
      <RequestChart data={data} />
      <Stats
        title="Chấm bài"
        items={[
          ["Đã chấm", judging.completed],
          ["Lỗi hạ tầng", judging.failed],
          ["Chấm p50", operationMillis(judging.p50Ms)],
          ["Chấm p95", operationMillis(judging.p95Ms)],
        ]}
      />
      <Stats
        title="Model"
        items={[
          ["Lượt gọi", model.calls],
          ["Độ trễ p50", operationMillis(model.p50Ms)],
          ["Độ trễ p95", operationMillis(model.p95Ms)],
          ["Lỗi model", model.errors],
          ["Quá hạn (timeout)", model.timeouts],
          ["Hết ngân sách", model.budgetExhausted],
          ["Tỷ lệ unsure", percent(semantic.unsureRate)],
          ["Token vào / ra", `${model.inputTokens} / ${model.outputTokens}`],
          ["Chi phí", operationUsd(model.costUsd)],
          ["Model thực tế", model.models.join(", ") || "Chưa gọi"],
        ]}
      />
      <Labs data={data.labs} />
    </>
  );
}

function Trace({ session, id }: { session: Session; id: string }) {
  const read = useCallback(
    (token: string, signal: AbortSignal) =>
      readOperationEvents(token, id, signal),
    [id],
  );
  const { state, refresh } = useOperationRequest(session, read, {
    resource: id,
  });
  // The API returns the newest first.
  const steps = [...(state?.data?.items ?? [])].reverse();
  return (
    <>
      <OperationRequestFeedback state={state} retry={refresh} />
      {state?.data &&
        (steps.length === 0 ? (
          <p>Không có bước nào cho mã {id}.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table" aria-label="Các bước chấm">
              <thead>
                <tr>
                  <th>Bước</th>
                  <th>Thời điểm ghi</th>
                  <th>Thời lượng</th>
                  <th>Kết quả</th>
                  <th>Model</th>
                  <th>Token</th>
                  <th>Chi phí</th>
                </tr>
              </thead>
              <tbody>
                {steps.map(
                  ({ kind, occurredAt, durationMs, attributes }, index) => (
                    <tr key={`${kind}-${index}`}>
                      <th scope="row">{kind}</th>
                      <td>
                        <ExactTime value={occurredAt} />
                      </td>
                      <td>{operationMillis(durationMs)}</td>
                      <td>
                        {[attributes?.constraint, attributes?.outcome]
                          .filter(Boolean)
                          .join(": ")}
                      </td>
                      <td>{attributes?.model}</td>
                      <td>
                        {attributes?.inputTokens !== undefined &&
                          attributes.inputTokens +
                            (attributes.outputTokens ?? 0)}
                      </td>
                      <td>
                        {attributes?.costUsd !== undefined &&
                          operationUsd(attributes.costUsd)}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        ))}
    </>
  );
}

function TraceLookup({
  session,
  trace,
}: {
  session: Session;
  trace?: string | undefined;
}) {
  const [input, setInput] = useState(trace ?? "");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    location.hash = traceLink(input.trim());
  }
  return (
    <section className="stack" aria-label="Trace theo mã bài nộp">
      <h2>Trace theo mã bài nộp</h2>
      <form className="stack" onSubmit={submit}>
        <label htmlFor="trace-id">Mã bài nộp</label>
        <input
          id="trace-id"
          required
          pattern="\s*[a-zA-Z0-9_\-]{1,128}\s*"
          autoComplete="off"
          spellCheck={false}
          value={input}
          onChange={(event) => setInput(event.target.value)}
        />
        <div className="actions">
          <button className="primary">Xem trace</button>
        </div>
      </form>
      {trace && <Trace key={trace} session={session} id={trace} />}
    </section>
  );
}

// Background refreshes stay quiet. Only a first load or a failure is announced.
function PendingOrStale<T>({
  request: { state, refresh },
}: {
  request: ReturnType<typeof useOperationRequest<T>>;
}) {
  return state?.data && !state.error ? null : (
    <OperationRequestFeedback state={state} retry={refresh} />
  );
}

export function MetricsPage({
  session,
  trace,
}: {
  session: Session;
  trace?: string | undefined;
}) {
  const [minutes, setMinutes] = useState(60);
  const readMetrics = useCallback(
    (token: string, signal: AbortSignal) =>
      readOperationMetrics(
        token,
        new Date(Date.now() - minutes * 60_000),
        signal,
      ),
    [minutes],
  );
  const options = { interval: REFRESH_MS };
  const metrics = useOperationRequest(session, readMetrics, {
    ...options,
    resource: String(minutes),
  });
  const overview = useOperationRequest(session, readOperations, options);
  const alerts = useOperationRequest(session, readOperationAlerts, options);
  const title = "Bảng số liệu";
  if (!canReadOperations(session)) return <OperationsDenied title={title} />;

  return (
    <main className="narrow wide stack">
      <Title>{title}</Title>
      <OperationsNavigation />
      <TraceLookup key={trace ?? ""} session={session} trace={trace} />
      <label className="window-picker">
        Khoảng thời gian{" "}
        <select
          value={minutes}
          onChange={(event) => setMinutes(Number(event.target.value))}
        >
          {windows.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <PendingOrStale request={metrics} />
      <PendingOrStale request={overview} />
      <PendingOrStale request={alerts} />
      {alerts.state?.data && <Alerts data={alerts.state.data} />}
      {metrics.state?.data && (
        <Figures data={metrics.state.data} overview={overview.state?.data} />
      )}
    </main>
  );
}
