import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { activity } from "../src/activity.js";
import { ProfilePage } from "../src/ProfilePage.js";
import { SessionGate } from "../src/SessionGate.js";
import { LoginPage } from "../src/LoginPage.js";
import { SubmissionHeatmap } from "../src/SubmissionHeatmap.js";
import { WorkspaceShell } from "../src/WorkspaceShell.js";

function renderProfile() {
  return render(
    <SessionGate>
      {(session, signOut) => (
        <WorkspaceShell
          key={session.token}
          session={session}
          signOut={signOut}
          hash="#/profile"
        >
          <ProfilePage session={session} />
        </WorkspaceShell>
      )}
    </SessionGate>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

function entry(id: string, submittedAt: string | null) {
  return {
    id,
    submittedAt,
    title: "Echo",
    labId: "echo",
    status: "judged" as const,
    isCounted: false,
  };
}

it("counts distinct attempts on Vietnam dates, including uncounted retries and a streak through yesterday", () => {
  const rows = [
    entry("a", "2026-12-16T16:59:00Z"),
    entry("b", "2026-12-16T17:00:00Z"),
    entry("b", "2026-12-16T17:00:00Z"),
    entry("c", "2026-12-17T00:00:00Z"),
    entry("d", null),
    entry("e", "bad"),
    entry("old", "2025-01-01T00:00:00Z"),
  ];
  const summary = activity(rows, 3, new Date("2026-12-18T12:00:00Z"));
  expect(summary).toMatchObject({
    total: 3,
    active: 2,
    streak: 2,
    longest: 2,
    missing: 2,
  });
  expect(summary.days.slice(-3).map((d) => d.count)).toEqual([1, 2, 0]);
  expect(activity(rows, 3, new Date("2026-12-19T12:00:00Z")).streak).toBe(0);
  expect(activity([], 3, new Date("2024-05-31T12:00:00Z")).days[0]?.key).toBe(
    "2024-02-29",
  );
});

it("retries incomplete history and supports keyboard navigation and month selection", async () => {
  let failed = false;
  const item = entry("a", new Date().toISOString());
  vi.stubGlobal("fetch", (url: string) => {
    if (!url.includes("cursor"))
      return Promise.resolve(
        Response.json({ items: [item], nextCursor: "second" }),
      );
    if (!failed) {
      failed = true;
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    return Promise.resolve(
      Response.json({
        items: [item, { ...item, id: "b" }, entry("c", null)],
        nextCursor: null,
      }),
    );
  });
  render(<SubmissionHeatmap token="student:fixture" />);
  const user = userEvent.setup();
  await user.click(await screen.findByText("Thử lại"));
  const today = await screen.findByRole("button", { name: /2 lần nộp$/ });
  expect(screen.getByText(/Bỏ qua 1/)).toBeVisible();
  await user.click(today);
  await user.keyboard("{ArrowLeft}");
  expect(today).not.toHaveFocus();
  await user.keyboard("{End}");
  expect(today).toHaveFocus();
  await user.selectOptions(screen.getByLabelText("Khoảng thời gian"), "12");
  expect(
    document.querySelectorAll("[data-level][type=button]").length,
  ).toBeGreaterThan(360);
});

it("keeps the password hidden when switching modes and handles throttling", async () => {
  const request = vi.fn(() =>
    Promise.resolve(new Response(null, { status: 429 })),
  );
  vi.stubGlobal("fetch", request);
  render(<LoginPage onSignIn={vi.fn()} />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Tên đăng nhập"), "fixture");
  await user.type(screen.getByLabelText("Mật khẩu"), "example");
  await user.click(screen.getByText("Hiện"));
  expect(screen.getByLabelText("Mật khẩu")).toHaveAttribute("type", "text");
  expect(request).not.toHaveBeenCalled();
  await user.click(screen.getByText("Đăng nhập"));
  expect(await screen.findByRole("alert")).toHaveTextContent("quá nhiều lần");
  await user.click(screen.getByText("Kích hoạt tài khoản"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByLabelText("Mật khẩu")).toHaveAttribute("type", "password");
  expect(screen.getByLabelText("Mật khẩu")).toHaveAttribute("maxlength", "128");
});

it("restores menu focus and clears the profile on session expiry", async () => {
  sessionStorage.setItem("leetkob:token", "student:fixture");
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      Response.json({
        items: path === "/classes" ? [{ id: "a", name: "Lớp A" }] : [],
        nextCursor: null,
        unreadCount: 0,
      }),
    ),
  );
  renderProfile();
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: /Sinh viên fixture/ });
  await user.click(button);
  await user.tab();
  await user.keyboard("{Escape}");
  expect(button).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("link", { name: "Hồ sơ của tôi" })).toHaveAttribute(
    "href",
    "#/profile",
  );
  expect(await screen.findByRole("link", { name: "Lớp A" })).toHaveAttribute(
    "href",
    "#/classes/a",
  );
  expect(await screen.findByText(/Chưa có bài nộp/)).toBeVisible();
  fireEvent(window, new Event("leetkob:session-expired"));
  expect(await screen.findByText(/Phiên đăng nhập đã hết hạn/)).toBeVisible();
  expect(screen.queryByText("Lớp A")).toBeNull();
});

it.each(["ta", "admin"])(
  "does not load student history on a %s profile",
  async (role) => {
    sessionStorage.setItem("leetkob:token", role + ":fixture");
    const calls: string[] = [];
    vi.stubGlobal("fetch", (path: string) => {
      calls.push(path);
      return Promise.resolve(
        Response.json({ items: [], nextCursor: null, unreadCount: 0 }),
      );
    });
    renderProfile();
    await waitFor(() => expect(calls).toContain("/classes"));
    expect(screen.getByText("fixture")).toBeVisible();
    expect(calls).not.toContain("/me/submissions");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /fixture/ }));
    await user.click(screen.getByText("Đăng xuất"));
    expect(await screen.findByLabelText("Tên đăng nhập")).toBeVisible();
    expect(screen.queryByText(/Phiên đăng nhập đã hết hạn/)).toBeNull();
  },
);

it("retries the class picker and links a lab only to an accessible class", async () => {
  let failed = false;
  vi.stubGlobal("fetch", (path: string) => {
    if (path === "/classes" && !failed) {
      failed = true;
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    return Promise.resolve(
      Response.json({
        items:
          path === "/classes"
            ? [{ id: "a", name: "Lớp A" }]
            : [{ id: "echo", classId: "a", status: "open" }],
        nextCursor: null,
      }),
    );
  });
  render(
    <WorkspaceShell
      session={{
        token: "student:fixture",
        role: "student",
        label: "Sinh viên",
      }}
      hash="#/labs/echo?submission=1"
      labId="echo"
      signOut={vi.fn()}
    >
      <main>Echo</main>
    </WorkspaceShell>,
  );
  expect(screen.getByText("Lớp của tôi")).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(screen.queryByText("Về lớp Lớp A")).toBeNull();
  await userEvent.click(await screen.findByText("Thử lại tải lớp"));
  expect(await screen.findByText("Về lớp Lớp A")).toHaveAttribute(
    "href",
    "#/classes/a",
  );
});

it("aborts a pending calendar on logout and starts with a fresh student profile", async () => {
  sessionStorage.setItem("leetkob:token", "student:first");
  let pending: AbortSignal | null | undefined;
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path === "/me/submissions" && !pending) {
      pending = init.signal;
      return new Promise<Response>((_, reject) =>
        pending?.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    }
    return Promise.resolve(
      Response.json({ items: [], nextCursor: null, unreadCount: 0 }),
    );
  });
  renderProfile();
  const user = userEvent.setup();
  await screen.findByText("Đang tải lịch nộp bài…");
  await user.click(screen.getByText("Sinh viên first"));
  await user.click(screen.getByText("Đăng xuất"));
  expect(pending?.aborted).toBe(true);
  await user.click(screen.getByText("Dùng mã truy cập PA#3"));
  await user.type(screen.getByLabelText("Mã truy cập"), "student:second");
  await user.click(screen.getByText("Đăng nhập"));
  expect(await screen.findByText("second")).toBeVisible();
  expect(await screen.findByText(/Chưa có bài nộp/)).toBeVisible();
  expect(screen.queryByText("first")).toBeNull();
});

it("preserves a session when a class request loses connectivity", async () => {
  sessionStorage.setItem("leetkob:token", "ta:fixture");
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
  renderProfile();
  expect(await screen.findByText("Thử lại tải lớp")).toBeVisible();
  expect(screen.getByText("fixture")).toBeVisible();
  expect(screen.queryByLabelText("Tên đăng nhập")).toBeNull();
});
