import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { LabPreflightPanel } from "../src/LabPreflightPanel.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows the weak-test warning and marks a prior report stale after a draft changes", async () => {
  vi.stubGlobal("fetch", (url: string) => {
    if (url.endsWith("/preflight-runs"))
      return Promise.resolve(
        Response.json({ id: "run-1", status: "queued" }, { status: 202 }),
      );
    return Promise.resolve(
      Response.json({
        status: "completed",
        draftVersion: 1,
        stale: false,
        referenceVerdicts: {
          verdict: "AC",
          tests: [{ test: 1, verdict: "AC" }],
        },
        samples: [{ label: "Mẫu thử", verdict: "AC", tests: [] }],
        warnings: [{ code: "incorrect-sample-passed", label: "Mẫu thử" }],
      }),
    );
  });
  const user = userEvent.setup();
  const view = render(
    <LabPreflightPanel draftId="draft" version={1} token="" />,
  );
  await user.type(
    screen.getByLabelText("Lời giải chuẩn C++17"),
    "synthetic reference source",
  );
  await user.click(screen.getByRole("button", { name: "Thêm mẫu sai" }));
  await user.type(screen.getByLabelText("Tên mẫu"), "Mẫu thử");
  await user.type(
    screen.getByLabelText("Mã nguồn mẫu"),
    "synthetic sample source",
  );
  await user.click(screen.getByRole("button", { name: "Kiểm định" }));
  expect(
    await screen.findByText("Mẫu sai “Mẫu thử” qua tất cả test."),
  ).toBeVisible();
  view.rerender(<LabPreflightPanel draftId="draft" version={2} token="" />);
  expect(
    screen.getByText("Kết quả thuộc phiên bản cũ của bản nháp."),
  ).toBeVisible();
});
