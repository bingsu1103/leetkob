import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { EvaluationReportPage } from "../src/EvaluationReportPage.js";

const latest = "c".repeat(40);
const earlier = "a".repeat(40);
const runAt = "2026-12-01T01:02:00.000Z";
const metrics = {
  caught: 9,
  violationLabels: 10,
  recall: 0.9,
  unsure: 2,
  pairs: 20,
  unsureRate: 0.1,
  wrongful: 0,
};
const admin = { role: "admin", token: "", label: "Quản trị" } as const;
const auditedCost = { modelCalls: 0, costUsd: 0 };

afterEach(() => vi.unstubAllGlobals());

it("compares two commits with denominators and shows each run's cost", async () => {
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      path === "/ops/reports/eval"
        ? Response.json({
            items: [
              {
                commit: latest,
                checkerVersion: "0.2.0",
                dataset: "eval-cases",
                runAt,
                metrics: null,
                exitCode: 2,
                cost: null,
                failure: "predictions-invalid",
              },
              {
                commit: earlier,
                checkerVersion: "0.1.0",
                dataset: "eval-cases",
                runAt: "2026-11-30T01:02:00.000Z",
                metrics,
                exitCode: 0,
                cost: auditedCost,
                repeatSummary: {
                  changedPairs: 1,
                  recallRange: { min: 0.9, max: 1 },
                  unsureRateRange: { min: 0.1, max: 0.2 },
                  runs: [
                    "2026-11-30T01:00:00.000Z",
                    "2026-11-30T01:01:00.000Z",
                    "2026-11-30T01:02:00.000Z",
                  ].map((time) => ({
                    runAt: time,
                    metrics,
                    exitCode: 0,
                    cost: auditedCost,
                  })),
                },
              },
            ],
          })
        : new Response(null, { status: 404 }),
    ),
  );
  render(<EvaluationReportPage session={admin} />);
  expect(await screen.findByText("Thất bại (mã thoát 2)")).toBeVisible();
  expect(screen.getByText("Dữ liệu dự đoán không hợp lệ.")).toBeVisible();
  expect(screen.getAllByText("Chưa có số liệu").length).toBeGreaterThan(0);

  const select = screen.getByLabelText("Đối chiếu với commit");
  await userEvent.selectOptions(
    select,
    within(select).getByRole("option", { name: /^aaaaaaaaaaaa · eval-cases/ }),
  );
  const comparison = screen.getByRole("region", { name: "Báo cáo đối chiếu" });
  expect(within(comparison).getByText(earlier)).toBeVisible();
  expect(within(comparison).getByText(/90\s*%\s*\(9\/10\)/)).toBeVisible();
  expect(within(comparison).getByText(/10\s*%\s*\(2\/20\)/)).toBeVisible();
  expect(
    within(comparison).getByText("Lượt gọi mô hình").nextElementSibling,
  ).toHaveTextContent("0");
  const runs = within(comparison).getByRole("table", {
    name: "Chi phí theo lần chạy",
  });
  expect(within(runs).getAllByRole("row")).toHaveLength(4);
  expect(within(runs).getAllByText(/0,00\s*USD/)).toHaveLength(3);
});

it("does not request eval reports for a student", () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  render(
    <EvaluationReportPage
      session={{ role: "student", token: "", label: "Sinh viên" }}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Bạn không có quyền xem dữ liệu vận hành.",
  );
  expect(request).not.toHaveBeenCalled();
});
