import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { RecoveryStatusPage } from "../src/RecoveryStatusPage.js";

const admin = { role: "admin", token: "", label: "Quản trị" } as const;

afterEach(() => vi.unstubAllGlobals());

it("distinguishes backup time, restore verification, and an invalid manifest", async () => {
  const backupAt = "2026-12-01T10:00:00.000Z";
  const restoreCheckedAt = "2026-12-01T11:00:00.000Z";
  const sampleChecks = {
    classes: 2,
    submissions: 4,
    gradeRevisions: null,
    appeals: 0,
  };
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      path === "/ops/reports/recovery"
        ? Response.json({
            items: [
              {
                id: "pending",
                backupAt,
                integrity: "ok",
                migrationVersion: null,
                sampleChecks: null,
              },
              {
                id: "verified",
                backupAt,
                restoreCheckedAt,
                integrity: "ok",
                migrationVersion: 1,
                sampleChecks,
              },
              {
                id: "invalid",
                backupAt,
                restoreCheckedAt: null,
                integrity: "invalid-manifest",
                migrationVersion: null,
                sampleChecks: null,
              },
            ],
          })
        : new Response(null, { status: 404 }),
    ),
  );
  render(<RecoveryStatusPage session={admin} />);
  expect(await screen.findByText("Đã xác minh phục hồi")).toBeVisible();
  expect(screen.getAllByText("Chưa thử phục hồi")).toHaveLength(2);
  expect(screen.getByText("Manifest không hợp lệ")).toBeVisible();
  const verified = screen.getByText("Đã xác minh phục hồi").closest("article");
  if (!verified) throw new Error("Expected verification details");
  expect(
    within(verified)
      .getByText("Thời điểm sao lưu")
      .nextElementSibling?.querySelector("time"),
  ).toHaveAttribute("datetime", backupAt);
  expect(
    within(verified)
      .getByText("Đã thử phục hồi lúc")
      .nextElementSibling?.querySelector("time"),
  ).toHaveAttribute("datetime", restoreCheckedAt);
  expect(
    within(verified).getByText("Phiên bản điểm").nextElementSibling,
  ).toHaveTextContent("Chưa kiểm tra");
  expect(
    within(verified).getByText("Khiếu nại").nextElementSibling,
  ).toHaveTextContent("0");
});

it("reports server access denial without showing backup metadata", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 403 })),
  );
  render(<RecoveryStatusPage session={admin} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Bạn không có quyền xem dữ liệu vận hành.",
  );
  expect(screen.queryByText("Thời điểm sao lưu")).toBeNull();
});
