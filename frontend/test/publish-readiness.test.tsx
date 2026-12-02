import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ReviewLab } from "../src/ReviewLab.js";
import type { Lab, PublicationReadiness } from "../src/api.js";

const ta = { token: "ta:t-a", role: "ta", label: "Trợ giảng" } as const;
const lab: Lab = {
  id: "lab-a",
  title: "Echo",
  statement: "Print a value.",
  deadline: "2026-12-01T10:00:00.000Z",
  constraints: [],
  publishedAt: null,
};
const blocked: PublicationReadiness = {
  classId: "class-a",
  deadline: lab.deadline,
  publishedAt: null,
  countedPendingJudge: 2,
  pendingReviews: 3,
  pendingRechecks: 1,
  canPublish: false,
};

afterEach(() => vi.unstubAllGlobals());

it("waits for server readiness and shows authoritative pending work before offering Publish", async () => {
  let finishReadiness: (() => void) | undefined;
  const readiness = new Promise<Response>((resolve) => {
    finishReadiness = () => resolve(Response.json(blocked));
  });
  vi.stubGlobal("fetch", (path: string) => {
    if (path.endsWith("/publication-readiness")) return readiness;
    if (path.endsWith("/reviews") || path.endsWith("/members"))
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    return Promise.resolve(Response.json(lab));
  });
  render(<ReviewLab lab={lab} session={ta} />);
  expect(screen.getByRole("button", { name: "Công bố điểm" })).toBeDisabled();
  finishReadiness?.();
  const checks = within(
    await screen.findByRole("region", { name: "Điều kiện công bố" }),
  );
  expect(checks.getByText("Chưa đủ điều kiện công bố")).toBeVisible();
  expect(checks.getByText("2 bài còn chờ chấm")).toBeVisible();
  expect(checks.getByText("3 mục còn chờ duyệt")).toBeVisible();
  expect(checks.getByText("1 bài đang soát lại")).toBeVisible();
  expect(screen.getByRole("button", { name: "Công bố điểm" })).toBeDisabled();
});

it("enables Publish after the server confirms readiness", async () => {
  const requested: string[] = [];
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (init.method === "POST") requested.push(path);
    if (path.endsWith("/publication-readiness")) {
      return Promise.resolve(
        Response.json({
          ...blocked,
          countedPendingJudge: 0,
          pendingReviews: 0,
          pendingRechecks: 0,
          canPublish: true,
        }),
      );
    }
    if (path.endsWith("/reviews") || path.endsWith("/members"))
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    return Promise.resolve(Response.json(lab));
  });
  render(<ReviewLab lab={lab} session={ta} />);
  expect(await screen.findByText("Có thể công bố điểm")).toBeVisible();
  expect(screen.getByRole("button", { name: "Công bố điểm" })).toBeEnabled();
  expect(requested).toEqual([]);
});

it("links a published lab to the class gradebook without keeping the Publish action", async () => {
  const publishedAt = "2026-12-02T10:00:00.000Z";
  vi.stubGlobal("fetch", (path: string) => {
    if (path.endsWith("/publication-readiness"))
      return Promise.resolve(Response.json({ ...blocked, publishedAt }));
    if (path.endsWith("/reviews") || path.endsWith("/members"))
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    return Promise.resolve(Response.json({ ...lab, publishedAt }));
  });
  render(<ReviewLab lab={{ ...lab, publishedAt }} session={ta} />);
  expect(
    await screen.findByRole("link", { name: "Mở sổ điểm" }),
  ).toHaveAttribute("href", "#/classes/class-a/gradebook");
  expect(screen.getByRole("status")).toHaveTextContent(/Đã công bố lúc/);
  expect(
    screen.queryByRole("button", { name: "Công bố điểm" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Điều kiện công bố" }),
  ).not.toBeInTheDocument();
});
