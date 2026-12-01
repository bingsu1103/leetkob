import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { GradingMetricsPage } from "../src/GradingMetricsPage.js";
import { OperationsPage } from "../src/OperationsPage.js";
import type { Session } from "../src/session.js";

const admin: Session = {
  role: "admin",
  label: "Quản trị thử nghiệm",
  token: "",
  accountId: "fixture-admin",
};
const observedAt = "2026-12-01T05:00:00.000Z";
const overview = {
  observedAt,
  queueDepth: 8,
  oldestQueuedMs: 40_000,
  workers: [{ id: "worker-1", lastSeen: observedAt, active: false }],
  retries: 2,
  judgeErrors: 1,
  providerSpend: 0.25,
  alerts: ["Worker không phản hồi"],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps the last observed queue and worker state marked stale after polling fails", async () => {
  vi.useFakeTimers();
  let attempts = 0;
  const request = vi.fn((path: string) => {
    if (path !== "/ops/overview") throw new Error("Unexpected route");
    return Promise.resolve(
      attempts++ === 0
        ? Response.json(overview)
        : new Response(null, { status: 503 }),
    );
  });
  vi.stubGlobal("fetch", request);

  const view = render(<OperationsPage session={admin} />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText("Worker không phản hồi")).toBeVisible();
  expect(screen.getByText("worker-1")).toBeVisible();
  expect(screen.getByText("Bài đang chờ").nextElementSibling).toHaveTextContent(
    "8",
  );
  expect(
    screen
      .getByText("Dữ liệu ghi nhận")
      .nextElementSibling?.querySelector("time"),
  ).toHaveAttribute("datetime", observedAt);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Dữ liệu có thể đã cũ");
  expect(screen.getByText("worker-1")).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
  view.unmount();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(2);
});

it("aborts an outstanding observation when the operations page closes", () => {
  const requests: AbortSignal[] = [];
  vi.stubGlobal("fetch", (_path: string, init: RequestInit) => {
    if (init.signal) requests.push(init.signal);
    return new Promise<Response>(() => {});
  });
  const view = render(<OperationsPage session={admin} />);
  expect(requests).toHaveLength(1);
  view.unmount();
  expect(requests[0]?.aborted).toBe(true);
});

it("opens a lab budget with the keyboard and preserves the selected lab on retry", async () => {
  let rejected = false;
  const request = vi.fn((path: string) => {
    if (path !== "/ops/labs/lab%20A/budget")
      throw new Error("Unexpected route");
    if (!rejected) {
      rejected = true;
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    return Promise.resolve(
      Response.json({
        reserved: 0.025,
        spent: 0.15,
        cap: 0.5,
        unsureByReason: { "model-timeout": 4 },
      }),
    );
  });
  vi.stubGlobal("fetch", request);

  render(<GradingMetricsPage session={admin} />);
  const user = userEvent.setup();
  const input = screen.getByLabelText("Mã lab");
  await user.click(input);
  await user.keyboard("lab A{Enter}");
  expect(await screen.findByRole("alert")).toBeVisible();
  const retry = screen.getByRole("button", { name: "Thử lại" });
  retry.focus();
  expect(retry).toHaveFocus();
  await user.keyboard("{Enter}");
  const budget = await screen.findByRole("region", { name: "Ngân sách lab" });
  expect(
    within(budget).getByText("Đã chi").nextElementSibling,
  ).toHaveTextContent(/0,15\s*USD/);
  expect(
    within(budget).getByText("model-timeout").nextElementSibling,
  ).toHaveTextContent("4");
  expect(input).toHaveValue("lab A");
  expect(request).toHaveBeenCalledTimes(2);
});

it("filters aggregate events by a trace ID selected with the keyboard", async () => {
  const event = {
    occurredAt: observedAt,
    kind: "submission.received",
    traceId: "trace-a",
    requestId: "request-a",
    durationMs: 12,
  };
  const request = vi.fn((path: string) => {
    if (path === "/ops/overview")
      return Promise.resolve(Response.json(overview));
    if (path === "/ops/events") {
      return Promise.resolve(
        Response.json({ items: [event, { ...event, traceId: "trace-b" }] }),
      );
    }
    if (path === "/ops/events?traceId=trace-a") {
      return Promise.resolve(Response.json({ items: [event] }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  vi.stubGlobal("fetch", request);
  render(<OperationsPage session={admin} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Sự kiện chấm" }));
  const selected = await screen.findByRole("button", { name: "Trace trace-a" });
  selected.focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Đang lọc trace trace-a")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Nhật ký chấm" })).toHaveFocus();
  expect(screen.queryByRole("button", { name: "Trace trace-b" })).toBeNull();
  expect(request).toHaveBeenLastCalledWith(
    "/ops/events?traceId=trace-a",
    expect.anything(),
  );
});
