import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { MySubmissionsPage } from "../src/MySubmissionsPage.js";
import type { Session } from "../src/session.js";
import { StudentDashboard } from "../src/StudentDashboard.js";

const session: Session = {
  accountId: "fixture-student",
  token: "",
  role: "student",
  label: "Sinh viên thử nghiệm",
};
const early = {
  id: "lab-b",
  classId: "class-b",
  title: "Mảng động",
  deadline: "2099-06-01T09:00:00Z",
  status: "open",
};
const late = {
  id: "lab-a",
  classId: "class-a",
  title: "Chuỗi ký tự",
  deadline: "2099-06-03T09:00:00Z",
  status: "open",
};

const earlyHistory = [
  {
    id: "latest-b",
    labId: early.id,
    title: early.title,
    submittedAt: "2099-05-01T09:00:00Z",
    status: "judged",
    verdict: "WA",
    isCounted: true,
  },
  {
    id: "previous-b",
    labId: early.id,
    title: early.title,
    submittedAt: "2099-05-01T08:00:00Z",
    status: "judged",
    verdict: "AC",
    isCounted: false,
  },
];

function page<T>(items: T[], nextCursor: string | null = null) {
  return Response.json({ items, nextCursor });
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it("orders open labs by deadline across two classes and shows the counted result", async () => {
  vi.stubGlobal("fetch", (path: string) => {
    switch (path) {
      case "/classes":
        return Promise.resolve(
          page([
            {
              id: "class-a",
              name: "Lập trình A",
              termId: "term-1",
              status: "active",
            },
            {
              id: "class-b",
              name: "Lập trình B",
              termId: "term-1",
              status: "active",
            },
          ]),
        );
      case "/me/labs?status=open":
        return Promise.resolve(page([late, early]));
      case "/labs/lab-a/my-submissions":
        return Promise.resolve(page([]));
      case "/labs/lab-b/my-submissions":
        return Promise.resolve(page(earlyHistory));
      default:
        return Promise.resolve(new Response(null, { status: 404 }));
    }
  });

  render(<StudentDashboard session={session} />);
  const labList = await screen.findByRole("list", { name: "Lab sắp đến hạn" });
  const rows = within(labList).getAllByRole("listitem");
  const first = rows[0];
  const second = rows[1];
  if (!first || !second) throw new Error("Expected both open labs");
  expect(
    within(first).getByRole("link", { name: early.title }),
  ).toHaveAttribute("href", "#/labs/lab-b");
  expect(
    within(second).getByRole("link", { name: late.title }),
  ).toHaveAttribute("href", "#/labs/lab-a");
  expect(await within(first).findByText("WA")).toBeVisible();
  expect(within(first).queryByText("AC")).toBeNull();
  expect(await within(second).findByText("Chưa nộp")).toBeVisible();
  expect(screen.getByRole("link", { name: "Lập trình B" })).toHaveAttribute(
    "href",
    "#/classes/class-b",
  );
  expect(screen.getByRole("link", { name: "Lịch sử nộp bài" })).toHaveAttribute(
    "href",
    "#/me/submissions",
  );
});

it("reads the counted and older attempts from the server with empty browser storage", async () => {
  const request = vi.fn((path: string) =>
    Promise.resolve(
      path === "/me/submissions"
        ? page(earlyHistory)
        : new Response(null, { status: 404 }),
    ),
  );
  vi.stubGlobal("fetch", request);

  render(<MySubmissionsPage session={session} />);
  const verdict = await screen.findByText("WA");
  const current = verdict.closest("li");
  const previous = screen.getByText("AC").closest("li");
  if (!current || !previous) throw new Error("Expected both attempt rows");
  expect(within(current).getByText("Được tính điểm")).toBeVisible();
  expect(within(previous).queryByText("Được tính điểm")).toBeNull();
  expect(
    within(previous).getByRole("link", { name: early.title }),
  ).toHaveAttribute("href", "#/labs/lab-b?submission=previous-b");
  expect(request).toHaveBeenCalledWith("/me/submissions", expect.anything());
  expect(localStorage.length).toBe(0);
});

it("pages a lab's server history without marking an older attempt as counted", async () => {
  const request = vi.fn((path: string) => {
    if (path === "/labs/lab-b/my-submissions")
      return Promise.resolve(page(earlyHistory.slice(0, 1), "latest-b"));
    if (path === "/labs/lab-b/my-submissions?cursor=latest-b")
      return Promise.resolve(page(earlyHistory.slice(1)));
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  vi.stubGlobal("fetch", request);

  render(<MySubmissionsPage session={session} labId="lab-b" />);
  expect(await screen.findByText("Được tính điểm")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Trang tiếp" }));
  expect(await screen.findByText("AC")).toBeVisible();
  expect(screen.queryByText("Được tính điểm")).toBeNull();
  expect(request).toHaveBeenCalledWith(
    "/labs/lab-b/my-submissions?cursor=latest-b",
    expect.anything(),
  );
  await userEvent.click(screen.getByRole("button", { name: "Trang đầu" }));
  expect(await screen.findByText("Được tính điểm")).toBeVisible();
});

it("keeps a history load failure visible until the same lab is retried", async () => {
  let failed = true;
  vi.stubGlobal("fetch", (path: string) => {
    if (path !== "/labs/lab-b/my-submissions") {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    if (failed) {
      failed = false;
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    return Promise.resolve(
      page([
        {
          id: "pending-b",
          labId: early.id,
          title: early.title,
          submittedAt: null,
          status: "running",
          isCounted: true,
        },
      ]),
    );
  });

  render(<MySubmissionsPage session={session} labId="lab-b" />);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Chưa có bài nộp.")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByText("Đang chấm")).toBeVisible();
  expect(screen.getByText("Chưa ghi thời gian nộp")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps open labs readable when a verdict query fails", async () => {
  vi.stubGlobal("fetch", (path: string) => {
    if (path === "/classes") {
      return Promise.resolve(
        page([
          {
            id: "class-b",
            name: "Lập trình B",
            termId: "term-1",
            status: "active",
          },
        ]),
      );
    }
    if (path === "/me/labs?status=open") return Promise.resolve(page([early]));
    return Promise.resolve(new Response(null, { status: 503 }));
  });

  render(<StudentDashboard session={session} />);
  expect(await screen.findByText("Chưa tải được kết quả")).toBeVisible();
  expect(screen.getByRole("link", { name: early.title })).toBeVisible();
  expect(screen.queryByText("Chưa nộp")).toBeNull();
});
