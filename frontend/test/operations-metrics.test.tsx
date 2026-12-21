import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { MetricsPage } from "../src/MetricsPage.js";
import { bucketRequests } from "../src/RequestChart.js";
import { parseToken, type Session } from "../src/session.js";

const viewer = parseToken("viewer:marker") as Session;
const firedAt = "2026-12-22T12:00:00.000Z";
const overview = {
  observedAt: firedAt,
  queueDepth: 12,
  oldestQueuedMs: 90_000,
  workers: [{ id: "worker-1", lastSeen: firedAt, active: true }],
  retries: 0,
  judgeErrors: 0,
  providerSpend: 0.1,
  alerts: [],
};
const metrics = {
  from: "2026-12-22T11:00:00.000Z",
  to: firedAt,
  requests: {
    total: 200,
    clientErrors: 4,
    serverErrors: 2,
    perMinute: [
      { minute: firedAt, total: 200, clientErrors: 4, serverErrors: 2 },
    ],
  },
  judging: { completed: 80, failed: 1, p50Ms: 1200, p95Ms: 4500 },
  model: {
    calls: 40,
    errors: 1,
    timeouts: 2,
    budgetExhausted: 3,
    p50Ms: 900,
    p95Ms: 3000,
    inputTokens: 4000,
    outputTokens: 500,
    costUsd: 0.08,
    models: ["fixture-model"],
  },
  semantic: { decisions: 40, unsure: 10, unsureRate: 0.25 },
  labs: [
    {
      labId: "lab-load",
      accepted: 80,
      students: 80,
      final: 79,
      duplicateSubmissions: 1,
      duplicateFinals: 0,
      reclaims: 2,
      firstAcceptedAt: "2026-12-22T11:50:00.000Z",
      lastAcceptedAt: "2026-12-22T11:50:09.000Z",
      lastCompletedAt: "2026-12-22T11:52:08.000Z",
      drainMs: 128_000,
      modelSubmissions: 40,
      modelCalls: 40,
      runCostUsd: 0.08,
      spent: 0.1,
      reserved: 0,
      cap: 0.5,
    },
  ],
};
const alerts = {
  slo: {
    objective: 0.95,
    verdictWithinMs: 60_000,
    from: firedAt,
    to: firedAt,
    accepted: 80,
    met: 60,
    ratio: 0.75,
  },
  items: [
    {
      id: 7,
      firedAt,
      resolvedAt: null,
      accepted: 80,
      met: 60,
      traceIds: ["trace-slow"],
    },
  ],
};
const events = [
  {
    occurredAt: "2026-12-22T12:00:03.000Z",
    kind: "model.completed",
    traceId: "trace-slow",
    requestId: null,
    durationMs: 900,
    attributes: {
      constraint: "C1",
      model: "fixture-model",
      outcome: "ok",
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.002,
    },
  },
  {
    occurredAt: firedAt,
    kind: "submission.received",
    traceId: "trace-slow",
    requestId: "request-1",
    durationMs: 12,
  },
];
let paths: string[];
let responses: Record<string, unknown>;

beforeEach(() => {
  paths = [];
  responses = {
    "/ops/metrics": metrics,
    "/ops/overview": overview,
    "/ops/alerts": alerts,
    "/ops/events?traceId=trace-slow": { items: events },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => {
      paths.push(path);
      const body =
        responses[path.startsWith("/ops/metrics") ? "/ops/metrics" : path];
      return Promise.resolve(
        body ? Response.json(body) : new Response(null, { status: 404 }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  location.hash = "";
});

it("shows queue, request, judging, model, spend and alert data together", async () => {
  render(<MetricsPage session={viewer} />);
  const value = async (label: string) =>
    (await screen.findByText(label)).nextElementSibling?.textContent;
  expect(await value("Bài đang chờ")).toBe("12");
  expect(await value("Chờ lâu nhất")).toContain("90");
  expect(await value("Lỗi máy chủ")).toContain("2");
  expect(await value("Chấm p95")).toContain("4.500");
  expect(await value("Quá hạn (timeout)")).toBe("2");
  expect(await value("Tỷ lệ unsure")).toMatch(/25\s*%/);
  expect(await value("Model thực tế")).toBe("fixture-model");

  const lab = screen.getByRole("row", { name: /lab-load/ });
  expect(lab).toHaveTextContent("79");
  expect(lab).toHaveTextContent("1 / 0");
  expect(lab).toHaveTextContent("128 giây");
  expect(lab).toHaveTextContent(/0,10\s*USD.*0,50\s*USD/);
  const alert = screen.getByRole("row", { name: /#7/ });
  expect(alert).toHaveTextContent("Đang mở");
  expect(within(alert).getByRole("link")).toHaveAttribute(
    "href",
    "#/ops/metrics?trace=trace-slow",
  );
});

it("lists the steps of a submission in order", async () => {
  render(<MetricsPage session={viewer} trace="trace-slow" />);
  const table = await screen.findByRole("table", { name: "Các bước chấm" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("submission.received");
  expect(rows[1]).toHaveTextContent("model.completed");
  expect(rows[1]).toHaveTextContent("fixture-model");
  expect(rows[1]).toHaveTextContent("120");
  expect(rows[1]).toHaveTextContent(/0,002\s*USD/);
});

it("links a submitted ID to its trace", async () => {
  render(<MetricsPage session={viewer} />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Mã bài nộp"), " trace-slow ");
  await user.click(screen.getByRole("button", { name: "Xem trace" }));
  expect(location.hash).toBe("#/ops/metrics?trace=trace-slow");
});

it("says so when a trace has no steps", async () => {
  responses["/ops/events?traceId=trace-none"] = { items: [] };
  render(<MetricsPage session={viewer} trace="trace-none" />);
  expect(
    await screen.findByText("Không có bước nào cho mã trace-none."),
  ).toBeVisible();
});

it("separates missing data from zero", async () => {
  responses["/ops/overview"] = {
    ...overview,
    queueDepth: 0,
    oldestQueuedMs: null,
    workers: [],
  };
  responses["/ops/alerts"] = {
    slo: { ...alerts.slo, accepted: 0, met: 0, ratio: null },
    items: [],
  };
  responses["/ops/metrics"] = {
    ...metrics,
    requests: { total: 0, clientErrors: 0, serverErrors: 0, perMinute: [] },
    judging: { completed: 0, failed: 0, p50Ms: null, p95Ms: null },
    model: { ...metrics.model, calls: 0, p50Ms: null, p95Ms: null, models: [] },
    semantic: { decisions: 0, unsure: 0, unsureRate: null },
    labs: [],
  };
  render(<MetricsPage session={viewer} />);
  const value = async (label: string) =>
    (await screen.findByText(label)).nextElementSibling?.textContent;
  expect(await value("Chờ lâu nhất")).toBe("Chưa đo");
  expect(await value("Chấm p95")).toBe("Chưa đo");
  expect(await value("Tỷ lệ unsure")).toBe("Chưa có dữ liệu");
  expect(await value("Model thực tế")).toBe("Chưa gọi");
  expect(await value("Lỗi máy chủ")).toBe("0");
  expect(screen.getByText("Chưa có cảnh báo nào.")).toBeVisible();
  expect(screen.getByText("Không có bài nộp trong khoảng này.")).toBeVisible();
});

it("shows when an alert was resolved and requests a longer range", async () => {
  responses["/ops/alerts"] = {
    ...alerts,
    items: [{ ...alerts.items[0], resolvedAt: "2026-12-22T12:20:00.000Z" }],
  };
  render(<MetricsPage session={viewer} />);
  expect(await screen.findByRole("row", { name: /#7/ })).toHaveTextContent(
    "Đã hết",
  );
  await userEvent
    .setup()
    .selectOptions(screen.getByLabelText(/Khoảng thời gian/), "24 giờ");
  await screen.findByText("Bài đang chờ");
  const from = paths
    .filter((path) => path.startsWith("/ops/metrics"))
    .map((path) => Date.parse(path.split("from=")[1] ?? ""))
    .at(-1);
  expect(Date.now() - (from ?? 0)).toBeGreaterThan(23 * 60 * 60_000);
});

it("reports a failed source and keeps the others", async () => {
  delete responses["/ops/alerts"];
  render(<MetricsPage session={viewer} />);
  expect(await screen.findByText("Bài đang chờ")).toBeVisible();
  expect(await screen.findByRole("alert")).toBeVisible();
});

it("groups long ranges into at most 60 bars and ignores rows outside them", () => {
  const row = (minute: string, total: number, serverErrors: number) => ({
    minute,
    total,
    serverErrors,
    clientErrors: 0,
  });
  const { minutes, buckets } = bucketRequests({
    ...metrics,
    from: "2026-12-22T10:00:00.000Z",
    to: "2026-12-22T11:59:00.000Z",
    requests: {
      ...metrics.requests,
      perMinute: [
        row("2026-12-22T10:00:00.000Z", 5, 1),
        row("2026-12-22T10:01:00.000Z", 7, 0),
        row("2026-12-22T11:59:00.000Z", 3, 3),
        row("2026-12-22T13:00:00.000Z", 99, 99),
      ],
    },
  });
  expect(minutes).toBe(2);
  expect(buckets).toHaveLength(60);
  expect(buckets[0]).toMatchObject({ total: 12, serverErrors: 1 });
  expect(buckets.at(-1)).toMatchObject({ total: 3, serverErrors: 3 });
  expect(buckets.reduce((sum, { total }) => sum + total, 0)).toBe(15);
});

it("denies the dashboard to students without requesting data", () => {
  render(<MetricsPage session={parseToken("student:one") as Session} />);
  expect(screen.getByRole("alert")).toHaveTextContent("không có quyền");
  expect(paths).toEqual([]);
});
