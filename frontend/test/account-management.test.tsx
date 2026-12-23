import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { AccountManagementPage } from "../src/AccountManagementPage.js";
import type { Account } from "../src/api.js";
import { stubDialog } from "./dialog.js";

const session = {
  token: "",
  accountId: "self",
  label: "Quản trị Thử",
  role: "admin" as const,
};
const created: Account = {
  id: "test-account",
  username: "member-one",
  displayName: "Người học mẫu",
  role: "student",
  active: true,
  activated: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows an activation code only in the create result and lets an administrator revoke sessions", async () => {
  let entries: Account[] = [];
  vi.stubGlobal("fetch", (path: string, options: RequestInit) => {
    if (path.endsWith("revoke-sessions"))
      return Promise.resolve(new Response(null, { status: 204 }));
    if (options.method === "POST") {
      entries = [created];
      return Promise.resolve(
        Response.json(
          {
            account: created,
            activationCode: "synthetic-activation-code",
            expiresAt: "2099-01-01T00:00:00.000Z",
          },
          { status: 201 },
        ),
      );
    }
    return Promise.resolve(Response.json({ items: entries, nextCursor: null }));
  });
  const user = userEvent.setup();
  const { unmount } = render(<AccountManagementPage session={session} />);
  expect(await screen.findByText("Chưa có tài khoản.")).toBeVisible();
  await user.type(screen.getByLabelText("Tên đăng nhập"), created.username);
  await user.type(screen.getByLabelText("Tên hiển thị"), created.displayName);
  await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));
  expect(await screen.findByText("synthetic-activation-code")).toBeVisible();

  unmount();
  render(<AccountManagementPage session={session} />);
  expect(await screen.findByText(created.displayName)).toBeVisible();
  expect(screen.queryByText("synthetic-activation-code")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Thu hồi phiên" }));
  expect(
    await screen.findByText("Đã thu hồi phiên của Người học mẫu."),
  ).toBeVisible();
});

it("keeps the account changes visible and explains when an update is rejected", async () => {
  vi.stubGlobal("fetch", (path: string, options: RequestInit) =>
    Promise.resolve(
      options.method === "PATCH"
        ? path.endsWith(created.id) &&
          typeof options.body === "string" &&
          options.body.includes("false")
          ? Response.json({ ...created, active: false })
          : new Response(null, { status: 409 })
        : Response.json({ items: [created], nextCursor: null }),
    ),
  );
  stubDialog();
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  const confirm = (name: string) =>
    user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name }),
    );
  await user.click(
    await screen.findByRole("button", { name: "Khóa tài khoản" }),
  );
  await confirm("Khóa tài khoản");
  expect(
    await screen.findByRole("button", { name: "Mở khóa tài khoản" }),
  ).toBeVisible();
  await user.selectOptions(
    screen.getByLabelText("Vai trò của Người học mẫu"),
    "ta",
  );
  await confirm("Đổi vai trò");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByLabelText("Vai trò của Người học mẫu")).toHaveValue(
    "student",
  );
});
