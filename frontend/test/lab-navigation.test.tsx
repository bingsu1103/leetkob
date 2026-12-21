import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/App.js";

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
  sessionStorage.clear();
  localStorage.clear();
});
const unavailable = () => new Response(null, { status: 503 });
const empty = { items: [], nextCursor: null, unreadCount: 0 };
function start(
  role: string,
  path: string,
  respond: (url: string) => Response = unavailable,
) {
  history.replaceState(null, "", "/#/" + path);
  sessionStorage.setItem("leetkob:token", role + ":demo");
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(respond(url)));
  render(<App />);
}
async function visit(path: string, name: string) {
  location.hash = "#/" + path;
  expect(await screen.findByRole("heading", { level: 1, name })).toBeVisible();
}
it("flushes source on history navigation and isolates labs even when a read must be retried", async () => {
  let failed = false;
  start("student", "labs/a", (url) => {
    if (url === "/labs/a" && !failed) {
      failed = true;
      return unavailable();
    }
    if (url === "/labs/a" || url === "/labs/b")
      return Response.json({
        id: url.slice(-1),
        title: "Problem " + url.slice(-1),
        statement: "Print",
        constraints: [],
        deadline: "2099-01-01T00:00:00Z",
        publishedAt: null,
      });
    return Response.json(empty);
  });
  fireEvent.click(await screen.findByText("Thử lại"));
  const editor = () => screen.getByLabelText("Mã nguồn C++17");
  await screen.findByLabelText("Mã nguồn C++17");
  fireEvent.change(editor(), { target: { value: "one" } });
  await visit("labs/a/history", "Lịch sử nộp bài");
  await visit("labs/b", "Problem b");
  expect(editor()).toHaveValue("");
  await visit("labs/a", "Problem a");
  expect(editor()).toHaveValue("one");
  fireEvent.click(screen.getByText("Đăng xuất"));
  expect(await screen.findByText("Dùng mã truy cập PA#3")).toBeVisible();
  expect(JSON.stringify(sessionStorage)).not.toContain("one");
});

it("keeps student routes available and never opens authoring for student deep links", async () => {
  start("student", "new", (url) =>
    url === "/classes/c"
      ? Response.json({ id: "c", name: "Student course", status: "active" })
      : unavailable(),
  );
  await visit("new", "Lớp của tôi");
  await visit("classes/%ZZ/new", "Lớp của tôi");
  await visit("me/submissions", "Lịch sử nộp bài");
  await visit("me/grades", "Điểm của tôi");
  await visit("appeals", "Khiếu nại của tôi");
  await visit("appeals/appeal", "Chi tiết khiếu nại");
  await visit("calendar", "Lịch của tôi");
  await visit("notifications", "Thông báo");
  await visit("labs/%ZZ", "Lớp của tôi");
  await visit("classes/c/drafts/d", "Student course");
  expect(screen.queryByLabelText("Tên lab")).toBeNull();
});

it("links unpublished labs to the correct TA editor after retrying a class request", async () => {
  let failed = false;
  start("ta", "classes/c/labs", (url) => {
    if (url === "/classes/c")
      return Response.json({ name: "Course", id: "c", status: "active" });
    if (url === "/classes/c/labs") {
      if (!failed) {
        failed = true;
        return unavailable();
      }
      return Response.json({
        items: [{ id: "d", status: "draft", title: "", deadline: "" }],
        nextCursor: "next",
      });
    }
    if (url.includes("cursor=next")) return Response.json(empty);
    return unavailable();
  });
  fireEvent.click(await screen.findByText("Thử lại"));
  const draft = () => screen.findByText("Bản nháp chưa đặt tên");
  expect(await draft()).toHaveAttribute("href", "#/classes/c/drafts/d");
  expect(screen.getByText("Chưa đặt")).toBeVisible();
  fireEvent.click(screen.getByText("Trang tiếp"));
  await screen.findByText("Chưa có lab phù hợp.");
  fireEvent.click(screen.getByText("Trang đầu"));
  fireEvent.click(await draft());
  expect(await screen.findByText("Thử lại")).toBeVisible();
  await visit("classes/c/templates", "Kho đề");
  await visit("classes/c/gradebook", "Sổ điểm");
  await visit("classes/c/appeals", "Hộp thư khiếu nại");
  await visit("review-tasks", "Cần duyệt");
  await visit("labs/l/budget", "Ngân sách lab");
  await visit("", "Tổng quan trợ giảng");
});

it("keeps the counted attempt distinct when the TA filters and pages through a lab", async () => {
  let failed = false;
  start("ta", "labs/l/submissions", (url) => {
    if (!url.startsWith("/labs/l/submission-overview")) return unavailable();
    if (!failed) {
      failed = true;
      return unavailable();
    }
    const roster = { total: 3, submitted: 2, missing: 1 };
    if (url.includes("cursor=") || url.includes("verdict="))
      return Response.json({ ...empty, roster });
    return Response.json({
      roster,
      nextCursor: "next",
      items: [
        {
          studentId: "a",
          submissionId: "r",
          status: "judged",
          verdict: "AC",
          counted: false,
        },
        { studentId: "a", submissionId: "s", status: "queued", counted: true },
        {
          studentId: "b",
          submissionId: "t",
          status: "judged",
          verdict: "WA",
          counted: true,
        },
      ],
    });
  });
  fireEvent.click(await screen.findByText("Thử lại"));
  expect(await screen.findByText("Mở lần nộp trước")).toHaveAttribute(
    "href",
    "#/labs/l?submission=r",
  );
  expect(screen.getByText("Mở lần nộp hiện tại")).toHaveAttribute(
    "href",
    "#/labs/l?submission=t",
  );
  fireEvent.click(screen.getByText("Trang sau"));
  await screen.findByText("Chưa có bài nộp.");
  fireEvent.click(screen.getByText("Trang trước"));
  await screen.findByText("Đang xếp hàng");
  fireEvent.change(screen.getByLabelText("Kết quả"), {
    target: { value: "CE" },
  });
  await screen.findByText("Không có bài nộp với kết quả này.");
});

it("keeps administrator navigation separate from TA authoring", async () => {
  start("admin", "new");
  await visit("new", "Tài khoản quản trị");
  await visit("admin/classes", "Quản lý lớp");
  await visit("admin/accounts", "Quản lý tài khoản");
  await visit("ops", "Tổng quan vận hành");
  await visit("ops/budget", "Ngân sách lab");
  await visit("ops/load-reports", "Báo cáo thử tải");
  await visit("ops/eval-reports", "Đánh giá checker");
  await visit("ops/recovery", "Sao lưu và phục hồi");
});
