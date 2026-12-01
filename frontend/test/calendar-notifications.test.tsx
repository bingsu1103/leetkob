import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { CalendarPage } from "../src/CalendarPage.js";
import { NotificationInboxPage } from "../src/NotificationInboxPage.js";

const session = { token: "", label: "Sinh viên", role: "student" } as const;
const date = "2026-12-07T11:00:00.000Z";

afterEach(() => vi.unstubAllGlobals());

it("renders Vietnam-time milestones and filters the calendar by the selected class", async () => {
  const calendarQueries: URLSearchParams[] = [];
  vi.stubGlobal("fetch", (resource: string) => {
    const url = new URL(resource, "https://local.test");
    if (url.pathname === "/classes") {
      return Promise.resolve(
        Response.json({
          items: [
            { id: "c-a", name: "Lớp A" },
            { id: "c-b", name: "Lớp B" },
          ],
          nextCursor: null,
        }),
      );
    }
    calendarQueries.push(url.searchParams);
    const items = [
      {
        id: "a",
        kind: "lab-deadline",
        dueAt: date,
        classId: "c-a",
        labId: "lab-a",
        title: "Mảng",
      },
      {
        id: "b",
        kind: "appeal-deadline",
        dueAt: date,
        classId: "c-b",
        labId: "lab-b",
        title: "Cây",
        submissionId: "submission-b",
      },
    ];
    return Promise.resolve(
      Response.json({
        items: items.filter(
          (item) =>
            !url.searchParams.has("classId") ||
            item.classId === url.searchParams.get("classId"),
        ),
      }),
    );
  });
  const user = userEvent.setup();
  render(<CalendarPage session={session} />);
  expect(await screen.findByText("Hạn nộp bài")).toBeVisible();
  expect(screen.getByText("Hạn khiếu nại")).toBeVisible();
  expect(screen.getAllByText(/18:00/)).toHaveLength(2);
  expect(screen.getByRole("link", { name: "Mảng" })).toHaveAttribute(
    "href",
    "#/labs/lab-a",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Lớp" }),
    "c-b",
  );
  expect(await screen.findByRole("link", { name: "Cây" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Mảng" })).not.toBeInTheDocument();
  expect(calendarQueries.at(-1)?.get("classId")).toBe("c-b");
});

it("keeps failed read acknowledgements unread and displays when a target is unavailable", async () => {
  const updatedCount = vi.fn();
  let writes = 0;
  const first = {
    id: "a",
    kind: "appeal.resolved",
    createdAt: date,
    readAt: null,
    target: {
      kind: "appeal",
      classId: "c-a",
      labId: "lab-a",
      submissionId: "s-a",
      appealId: "appeal-a",
    },
  };
  vi.stubGlobal("fetch", (resource: string, init: RequestInit) => {
    if (init.method === "PUT") {
      writes++;
      if (writes === 1)
        return Promise.resolve(
          Response.json(
            { detail: "Chưa lưu được trạng thái." },
            { status: 500 },
          ),
        );
      return Promise.resolve(Response.json({ ...first, readAt: date }));
    }
    expect(resource).toMatch(/^\/me\/notifications/);
    return Promise.resolve(
      Response.json({
        items: [
          first,
          {
            id: "b",
            kind: "lab.published",
            createdAt: date,
            readAt: date,
            target: null,
          },
        ],
        nextCursor: null,
        unreadCount: 1,
      }),
    );
  });
  const user = userEvent.setup();
  render(
    <NotificationInboxPage
      session={session}
      onUnreadCountChange={updatedCount}
    />,
  );
  expect(
    await screen.findByRole("link", { name: "Mở khiếu nại" }),
  ).toHaveAttribute("href", "#/appeals/appeal-a");
  expect(
    screen.getByText("Bạn không còn quyền mở nội dung này."),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Đánh dấu đã đọc" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText("1 chưa đọc")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Đánh dấu đã đọc" }));
  expect(await screen.findByText("0 chưa đọc")).toBeVisible();
  expect(updatedCount).toHaveBeenLastCalledWith(0);
});
