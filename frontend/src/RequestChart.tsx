import type { OperationsMetrics } from "./api.js";
import { formatTime } from "./ui.js";

const WIDTH = 720;
const HEIGHT = 170;
const LEFT = 44;
const BOTTOM = 22;
const TOP = 8;
const MAX_BARS = 60;
const MINUTE_MS = 60_000;

interface Bucket {
  start: number;
  total: number;
  serverErrors: number;
}

// Minutes without traffic stay visible as gaps.
export function bucketRequests(data: OperationsMetrics): {
  minutes: number;
  buckets: Bucket[];
} {
  const from = Math.floor(Date.parse(data.from) / MINUTE_MS) * MINUTE_MS;
  const span = Math.floor((Date.parse(data.to) - from) / MINUTE_MS) + 1;
  const minutes = Math.max(1, Math.ceil(span / MAX_BARS));
  const buckets = Array.from(
    { length: Math.ceil(span / minutes) },
    (_, index) => ({
      start: from + index * minutes * MINUTE_MS,
      total: 0,
      serverErrors: 0,
    }),
  );
  for (const row of data.requests.perMinute) {
    const index = Math.floor(
      (Date.parse(row.minute) - from) / (minutes * MINUTE_MS),
    );
    const bucket = buckets[index];
    if (!bucket) continue;
    bucket.total += row.total;
    bucket.serverErrors += row.serverErrors;
  }
  return { minutes, buckets };
}

export function RequestChart({ data }: { data: OperationsMetrics }) {
  const { minutes, buckets } = bucketRequests(data);
  const peak = Math.max(1, ...buckets.map(({ total }) => total));
  const plot = HEIGHT - TOP - BOTTOM;
  const slot = (WIDTH - LEFT) / buckets.length;
  const bar = Math.min(24, Math.max(1, slot - 2));
  const scale = (value: number) => (value / peak) * plot;
  const clock = (time: number) =>
    new Date(time).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const last = buckets.at(-1);

  return (
    <figure className="stack request-chart">
      <figcaption>
        <strong>
          Yêu cầu HTTP mỗi {minutes === 1 ? "phút" : `${minutes} phút`}
        </strong>
        <span>
          <i className="key-requests" aria-hidden="true" /> Không lỗi máy chủ
        </span>
        <span>
          <i className="key-errors" aria-hidden="true" /> Lỗi máy chủ (5xx)
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Số yêu cầu HTTP theo thời gian"
      >
        {[0, peak].map((value) => (
          <g key={value}>
            <line
              x1={LEFT}
              x2={WIDTH}
              y1={TOP + plot - scale(value)}
              y2={TOP + plot - scale(value)}
              className="grid"
            />
            <text
              x={LEFT - 8}
              y={TOP + plot - scale(value) + 4}
              textAnchor="end"
            >
              {value.toLocaleString("vi-VN")}
            </text>
          </g>
        ))}
        {buckets.map(({ start, total, serverErrors }, index) => {
          const x = LEFT + index * slot + (slot - bar) / 2;
          const errors = scale(serverErrors);
          const rest = scale(total - serverErrors);
          return (
            <g key={start} className="slot">
              <rect
                className="requests"
                x={x}
                y={TOP + plot - rest}
                width={bar}
                height={rest}
              />
              <rect
                className="errors"
                x={x}
                y={TOP + plot - rest - errors}
                width={bar}
                height={Math.max(0, errors - (rest > 0 ? 1 : 0))}
              />
              <rect
                className="hit"
                x={LEFT + index * slot}
                y={TOP}
                width={slot}
                height={plot}
              >
                <title>{`${clock(start)}: ${total} yêu cầu, ${serverErrors} lỗi máy chủ`}</title>
              </rect>
            </g>
          );
        })}
        <text x={LEFT} y={HEIGHT - 4}>
          {clock(Date.parse(data.from))}
        </text>
        {last && (
          <text x={WIDTH} y={HEIGHT - 4} textAnchor="end">
            {clock(Date.parse(data.to))}
          </text>
        )}
      </svg>
      <details>
        <summary>Xem dạng bảng</summary>
        <table className="data-table">
          <thead>
            <tr>
              <th>Phút</th>
              <th>Yêu cầu</th>
              <th>Lỗi 4xx</th>
              <th>Lỗi 5xx</th>
            </tr>
          </thead>
          <tbody>
            {data.requests.perMinute.map((row) => (
              <tr key={row.minute}>
                <td>{formatTime(row.minute)}</td>
                <td>{row.total}</td>
                <td>{row.clientErrors}</td>
                <td>{row.serverErrors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
