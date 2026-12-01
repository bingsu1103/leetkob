import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { RosterPage } from "../src/RosterPage.js";
import { WorkspaceShell } from "../src/WorkspaceShell.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("includes classes from later API pages in the workspace switcher", async () => {
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(
      Response.json(
        url.includes("cursor=")
          ? {
              items: [{ id: "class-26", name: "Lớp trang sau" }],
              nextCursor: null,
            }
          : {
              items: [{ id: "class-01", name: "Lớp trang đầu" }],
              nextCursor: "class-25",
            },
      ),
    ),
  );
  render(
    <WorkspaceShell
      session={{ token: "ta:fixture", label: "Trợ giảng", role: "ta" }}
      hash="#/classes/class-26"
      classId="class-26"
      signOut={() => undefined}
    >
      <main>Nội dung</main>
    </WorkspaceShell>,
  );
  expect(
    await screen.findByRole("option", { name: "Lớp trang sau" }),
  ).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Chuyển lớp" })).toHaveValue(
    "class-26",
  );
});

it("shows blocking line errors, then confirms an import after a corrected preview", async () => {
  let requested = 0;
  vi.stubGlobal("fetch", (url: string) => {
    if (url.endsWith("/commit"))
      return Promise.resolve(Response.json({ inserted: 1, skipped: 0 }));
    requested += 1;
    return Promise.resolve(
      Response.json({
        previewId: "preview",
        rows: [
          requested === 1
            ? {
                line: 2,
                username: "unknown",
                status: "unknown-account",
                blocking: true,
              }
            : { line: 2, username: "member", status: "ready", blocking: false },
        ],
      }),
    );
  });
  const user = userEvent.setup();
  render(
    <RosterPage
      session={{ token: "", label: "Trợ giảng", role: "ta" }}
      classId="class"
      updated={() => undefined}
    />,
  );
  const csv = screen.getByLabelText("CSV có cột username");
  await user.type(csv, "username{enter}unknown");
  await user.click(screen.getByRole("button", { name: "Xem trước" }));
  expect(
    await screen.findByText("Không tìm thấy tài khoản sinh viên"),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Xác nhận thêm" })).toBeDisabled();
  await user.clear(csv);
  await user.type(csv, "username{enter}member");
  await user.click(screen.getByRole("button", { name: "Xem trước" }));
  await user.click(
    await screen.findByRole("button", { name: "Xác nhận thêm" }),
  );
  expect(
    await screen.findByText("Đã thêm 1 sinh viên. Bỏ qua 0 dòng."),
  ).toBeVisible();
});
