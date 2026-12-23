import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AccountManagementPage } from "../src/AccountManagementPage.js";
import { ClassManagementPage } from "../src/ClassManagementPage.js";
import { HomePage } from "../src/HomePage.js";
import type { Account } from "../src/api.js";
import { stubDialog } from "./dialog.js";

const session = {
  token: "",
  accountId: "self",
  label: "Quản trị Thử",
  role: "admin" as const,
};
const an: Account = {
  id: "an",
  username: "nguyen-an",
  displayName: "Nguyễn An",
  role: "student",
  active: true,
  activated: true,
};
const binh: Account = {
  ...an,
  id: "binh",
  username: "binh-ta",
  displayName: "Trần Bình",
  role: "ta",
  activated: false,
};
const chi: Account = {
  ...an,
  id: "chi",
  username: "chi-locked",
  displayName: "Lê Chi",
  active: false,
};
let patches: { path: string; body: unknown }[];
let respond: (path: string, init: RequestInit) => Promise<Response>;

beforeEach(() => {
  stubDialog();
  patches = [];
  respond = (path, init) => {
    if (init.method !== "PATCH")
      return Promise.resolve(
        Response.json({ items: [an, binh, chi], nextCursor: null }),
      );
    const body = JSON.parse(init.body as string) as Partial<Account>;
    patches.push({ path, body });
    return Promise.resolve(Response.json({ ...an, ...body }));
  };
  vi.stubGlobal("fetch", (path: string, init: RequestInit) =>
    respond(path, init),
  );
});

afterEach(() => vi.unstubAllGlobals());

const roleOf = (name: string) => screen.getByLabelText(`Vai trò của ${name}`);

it("explains a role change and keeps the old role when cancelled", async () => {
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  await user.selectOptions(
    await screen.findByLabelText("Vai trò của Nguyễn An"),
    "ta",
  );
  const dialog = screen.getByRole("dialog", { name: "Đổi vai trò tài khoản?" });
  expect(dialog).toHaveTextContent("Nguyễn An (nguyen-an)");
  expect(dialog).toHaveTextContent("Sinh viên → Trợ giảng");
  expect(dialog).toHaveTextContent(/phiên đăng nhập.*kết thúc/);
  await user.click(within(dialog).getByRole("button", { name: "Hủy" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(roleOf("Nguyễn An")).toHaveValue("student");

  await user.selectOptions(roleOf("Nguyễn An"), "ta");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(roleOf("Nguyễn An")).toHaveValue("student");
  expect(patches).toEqual([]);
});

it("sends a confirmed change once and blocks cancelling while it runs", async () => {
  let release: (() => void) | undefined;
  const answer = respond;
  respond = async (path, init) => {
    if (init.method === "PATCH")
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return answer(path, init);
  };
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  await user.selectOptions(
    await screen.findByLabelText("Vai trò của Nguyễn An"),
    "ta",
  );
  const confirm = screen.getByRole("button", { name: "Đổi vai trò" });
  await user.click(confirm);
  expect(screen.getByRole("button", { name: "Đang lưu…" })).toBeDisabled();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toBeVisible();
  release?.();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(
    screen.getByText("Đã đổi vai trò của Nguyễn An thành Trợ giảng."),
  ).toBeVisible();
  expect(roleOf("Nguyễn An")).toHaveValue("ta");
  expect(patches).toEqual([
    { path: "/admin/accounts/an", body: { role: "ta" } },
  ]);
});

it("names the person before locking and unlocks without a dialog", async () => {
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  const row = (await screen.findByText("Nguyễn An")).closest("li");
  if (!row) throw new Error("Expected an account row");
  await user.click(within(row).getByRole("button", { name: "Khóa tài khoản" }));
  const dialog = screen.getByRole("dialog", { name: "Khóa tài khoản này?" });
  expect(dialog).toHaveTextContent("Nguyễn An (nguyen-an)");
  expect(dialog).toHaveTextContent(/không đăng nhập được/);
  expect(patches).toEqual([]);
  await user.click(
    within(dialog).getByRole("button", { name: "Khóa tài khoản" }),
  );
  expect(
    await screen.findByText("Đã khóa tài khoản của Nguyễn An."),
  ).toBeVisible();
  expect(patches).toEqual([
    { path: "/admin/accounts/an", body: { active: false } },
  ]);
  await user.click(
    within(row).getByRole("button", { name: "Mở khóa tài khoản" }),
  );
  expect(
    await screen.findByText("Đã mở khóa tài khoản của Nguyễn An."),
  ).toBeVisible();
});

it("offers only assignable roles", async () => {
  render(<AccountManagementPage session={session} />);
  const select = await screen.findByLabelText("Vai trò của Nguyễn An");
  expect(
    within(select)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Trợ giảng", "Sinh viên", "Quản trị"]);
});

it("counts and filters only the accounts on this page", async () => {
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  const summary = await screen.findByRole("group", {
    name: "Số tài khoản trong trang này",
  });
  expect(summary).toHaveTextContent("Đang hoạt động1");
  expect(summary).toHaveTextContent("Chờ kích hoạt1");
  expect(summary).toHaveTextContent("Đã khóa1");
  const names = () =>
    within(screen.getByRole("list", { name: "Tài khoản" }))
      .getAllByRole("listitem")
      .map((item) => within(item).getByRole("strong").textContent);

  await user.type(screen.getByLabelText("Tìm trong trang này"), "TRẦN");
  expect(names()).toEqual(["Trần Bình"]);
  await user.clear(screen.getByLabelText("Tìm trong trang này"));
  await user.type(screen.getByLabelText("Tìm trong trang này"), "nguyen-");
  expect(names()).toEqual(["Nguyễn An"]);
  await user.clear(screen.getByLabelText("Tìm trong trang này"));
  await user.selectOptions(
    screen.getByLabelText("Lọc theo vai trò"),
    "student",
  );
  expect(names()).toEqual(["Nguyễn An", "Lê Chi"]);
  await user.selectOptions(
    screen.getByLabelText("Lọc theo trạng thái"),
    "locked",
  );
  expect(names()).toEqual(["Lê Chi"]);
  await user.selectOptions(screen.getByLabelText("Lọc theo vai trò"), "admin");
  expect(
    screen.getByText("Không có tài khoản phù hợp trong trang này."),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(names()).toHaveLength(3);
});

it("keeps the list and offers a retry when loading another page fails", async () => {
  let fail = false;
  respond = (path) =>
    Promise.resolve(
      fail && path.includes("cursor")
        ? new Response(null, { status: 503 })
        : Response.json({
            items: [path.includes("cursor") ? binh : an],
            nextCursor: path.includes("cursor") ? null : "next",
          }),
    );
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  await screen.findByText("Nguyễn An");
  fail = true;
  await user.click(screen.getByRole("button", { name: "Trang tiếp" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText("Nguyễn An")).toBeVisible();
  fail = false;
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByText("Trần Bình")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows the activation deadline with a full year, 24-hour time and zone", async () => {
  const answer = respond;
  respond = (path, init) =>
    init.method === "POST"
      ? Promise.resolve(
          Response.json(
            {
              account: an,
              activationCode: "synthetic-activation-code",
              expiresAt: "2099-01-02T13:05:00.000Z",
            },
            { status: 201 },
          ),
        )
      : answer(path, init);
  const user = userEvent.setup();
  render(<AccountManagementPage session={session} />);
  await user.type(screen.getByLabelText("Tên đăng nhập"), "nguyen-an");
  await user.type(screen.getByLabelText("Tên hiển thị"), "Nguyễn An");
  await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));
  const note = (await screen.findByText("synthetic-activation-code")).closest(
    "p",
  );
  expect(note).toHaveTextContent(/2099/);
  expect(note).toHaveTextContent(/\d{2}:05/);
  expect(note).toHaveTextContent(/GMT|UTC/);
});

it("retries terms and classes after a failure and names each state", async () => {
  let termsFail = true;
  let classesFail = true;
  respond = (path) => {
    if (path === "/admin/terms")
      return Promise.resolve(
        termsFail
          ? new Response(null, { status: 503 })
          : Response.json({
              items: [{ id: "t1", name: "HK1", status: "active" }],
            }),
      );
    return Promise.resolve(
      classesFail
        ? new Response(null, { status: 503 })
        : Response.json({ items: [], nextCursor: null }),
    );
  };
  const user = userEvent.setup();
  render(<ClassManagementPage session={session} />);
  expect(screen.getByText("Đang tải học kỳ…")).toBeVisible();
  expect(await screen.findByRole("alert")).toBeVisible();
  termsFail = false;
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByLabelText("Chọn học kỳ")).toHaveValue("t1");
  expect(await screen.findByRole("alert")).toBeVisible();
  classesFail = false;
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByText("Học kỳ này chưa có lớp.")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("says when no term exists", async () => {
  respond = () => Promise.resolve(Response.json({ items: [] }));
  render(<ClassManagementPage session={session} />);
  expect(await screen.findByText(/Chưa có học kỳ/)).toBeVisible();
});

it("links the administrator home to classes, accounts and operations", () => {
  render(<HomePage session={session} />);
  for (const [name, href] of [
    ["Quản lý lớp", "#/admin/classes"],
    ["Quản lý tài khoản", "#/admin/accounts"],
    ["Vận hành", "#/ops/metrics"],
  ] as const)
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
});
