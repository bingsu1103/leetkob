import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LoadReportPage } from "../src/LoadReportPage.js";

afterEach(() => vi.unstubAllGlobals());

it("shows dirty-run provenance, separate p95 stages, and failure for 79 of 80 receipts", async () => {
  const commit = "a3bea3641c7ab0aefd62387949d7b8a6ce80a115";
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      path === "/ops/reports/load"
        ? Response.json({
            items: [
              {
                commit,
                environment: {
                  observedAt: "2026-12-01T09:30:09.947Z",
                  cpu: "Apple M2",
                  platform: "darwin",
                  architecture: "arm64",
                  workingTreeDirty: true,
                  restartWorker: false,
                },
                attempted: 80,
                accepted: 79,
                distinctReceipts: 79,
                completed: 79,
                p95AcceptMs: 68,
                p95JudgeMs: 1605,
                retryCount: 0,
                finalVerdicts: { AC: 79 },
                passed: true,
              },
            ],
          })
        : new Response(null, { status: 404 }),
    ),
  );

  render(
    <LoadReportPage
      session={{ role: "admin", token: "", label: "Quản trị" }}
    />,
  );
  expect(await screen.findByText("Thất bại")).toBeVisible();
  expect(screen.getByText("79/80")).toBeVisible();
  expect(screen.getByText(commit)).toBeVisible();
  expect(screen.getByText(/Apple M2/)).toBeVisible();
  expect(screen.getByText("Checkout có thay đổi chưa commit")).toBeVisible();
  const timing = screen.getByRole("region", { name: "Độ trễ p95" });
  expect(
    within(timing).getByText("Nhận biên nhận").nextElementSibling,
  ).toHaveTextContent("68 ms");
  expect(
    within(timing).getByText("Chờ worker").nextElementSibling,
  ).toHaveTextContent("Chưa đo");
  expect(
    within(timing).getByText("Chấm bài").nextElementSibling,
  ).toHaveTextContent(/1[.\s]?605 ms/);
});
