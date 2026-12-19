import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { App } from "../src/App.js";
import { MetricsPage } from "../src/MetricsPage.js";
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
      duplicateFinals: 0,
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

beforeEach(() => {
  paths = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => {
      paths.push(path);
      const body = path.startsWith("/ops/metrics")
        ? metrics
        : path === "/ops/overview"
          ? overview
          : path === "/ops/alerts"
            ? alerts
            : path === "/ops/events?traceId=trace-slow"
              ? { items: events }
              : undefined;
      return Promise.resolve(
        body ? Response.json(body) : new Response(null, { status: 404 }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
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
  expect(lab).toHaveTextContent(/0,10\s*USD.*0,50\s*USD/);
  const alert = screen.getByRole("row", { name: /#7/ });
  expect(alert).toHaveTextContent("Đang mở");
  expect(within(alert).getByRole("link")).toHaveAttribute(
    "href",
    "#/ops/metrics?trace=trace-slow",
  );
});

it("looks up a submission ID and lists its steps in order", async () => {
  location.hash = "#/ops/metrics";
  sessionStorage.setItem("leetkob:token", "viewer:marker");
  render(<App />);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Mã bài nộp"), "trace-slow");
  await user.click(screen.getByRole("button", { name: "Xem trace" }));
  const table = await screen.findByRole("table", { name: "Các bước chấm" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("submission.received");
  expect(rows[1]).toHaveTextContent("model.completed");
  expect(rows[1]).toHaveTextContent("fixture-model");
  expect(rows[1]).toHaveTextContent("120");
  expect(rows[1]).toHaveTextContent(/0,002\s*USD/);
});

it("opens the dashboard for a viewer without calling other endpoints", async () => {
  location.hash = "#/me/submissions";
  sessionStorage.setItem("leetkob:token", "viewer:marker");
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: "Bảng số liệu" }),
  ).toBeVisible();
  await screen.findByText("Bài đang chờ");
  expect(screen.queryByRole("link", { name: "Lớp của tôi" })).toBeNull();
  expect(paths.every((path) => path.startsWith("/ops/"))).toBe(true);
});

it("denies the dashboard to students without requesting data", () => {
  render(<MetricsPage session={parseToken("student:one") as Session} />);
  expect(screen.getByRole("alert")).toHaveTextContent("không có quyền");
  expect(paths).toEqual([]);
});
