import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { LabSubmissionsPage } from "../src/LabSubmissionsPage.js";
import { ReviewInboxPage } from "../src/ReviewInboxPage.js";
import { TaDashboard } from "../src/TaDashboard.js";

const session = { token: "", label: "Trợ giảng", role: "ta" } as const;
const deadline = "2026-12-03T00:00:00.000Z";
const dashboard = {
  classes: [{ id: "class-a", name: "Lớp A" }],
  upcomingLabs: [
    {
      id: "lab-a",
      classId: "class-a",
      title: "Mảng",
      deadline,
      publishedAt: null,
    },
  ],
  countsByLab: [
    {
      labId: "lab-a",
      classId: "class-a",
      title: "Mảng",
      deadline,
      submitted: 1,
      missing: 2,
      attempts: 2,
      requiredPending: 1,
      unsure: 1,
      judgingPending: 0,
    },
  ],
};

afterEach(() => {
  history.replaceState(null, "", "#/");
  vi.unstubAllGlobals();
});

it("links from the dashboard to review tasks and attempts for the selected lab", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(dashboard)));
  render(<TaDashboard session={session} />);
  expect(
    await screen.findByRole("link", { name: "Cần duyệt" }),
  ).toHaveAttribute("href", "#/review-tasks");
  expect(
    screen.getByRole("link", { name: "Danh sách bài nộp" }),
  ).toHaveAttribute("href", "#/labs/lab-a/submissions");
  expect(screen.getByText("Sắp đến hạn")).toBeVisible();
});

it("restores class and state filters from the URL and links directly to evidence", async () => {
  history.replaceState(null, "", "#/review-tasks?classId=class-a&state=unsure");
  const queries: URLSearchParams[] = [];
  vi.stubGlobal("fetch", (resource: string) => {
    const url = new URL(resource, "https://local.test");
    if (url.pathname === "/me/ta-dashboard")
      return Promise.resolve(Response.json(dashboard));
    queries.push(url.searchParams);
    return Promise.resolve(
      Response.json({
        items:
          url.searchParams.get("state") === "unsure"
            ? [
                {
                  classId: "class-a",
                  labId: "lab-a",
                  submissionId: "submission-a",
                  constraintId: "criterion-1",
                  required: true,
                  proposedVerdict: "unsure",
                  state: "unsure",
                  assigneeId: null,
                  version: 1,
                },
              ]
            : [],
        nextCursor: null,
      }),
    );
  });
  const user = userEvent.setup();
  render(<ReviewInboxPage session={session} />);
  expect(
    await screen.findByRole("link", { name: "Xem bằng chứng" }),
  ).toHaveAttribute(
    "href",
    "#/labs/lab-a?submission=submission-a&constraint=criterion-1",
  );
  expect(screen.getByRole("combobox", { name: "Trạng thái" })).toHaveValue(
    "unsure",
  );
  expect(screen.getByRole("combobox", { name: "Lớp" })).toHaveValue("class-a");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Trạng thái" }),
    "reviewed",
  );
  expect(
    await screen.findByText("Không có mục phù hợp với bộ lọc."),
  ).toBeVisible();
  expect(location.hash).toBe("#/review-tasks?classId=class-a&state=reviewed");
  expect(queries.at(-1)?.get("classId")).toBe("class-a");
});

it("opens a previous attempt from the submissions table and filters verdicts", async () => {
  const queries: URLSearchParams[] = [];
  vi.stubGlobal("fetch", (resource: string) => {
    const url = new URL(resource, "https://local.test");
    queries.push(url.searchParams);
    const rows = [
      {
        submissionId: "new",
        studentId: "student-a",
        status: "judged",
        verdict: "WA",
        counted: true,
      },
      {
        submissionId: "old",
        studentId: "student-a",
        status: "judged",
        verdict: "AC",
        counted: false,
      },
    ];
    return Promise.resolve(
      Response.json({
        items: rows.filter(
          (row) =>
            !url.searchParams.has("verdict") ||
            row.verdict === url.searchParams.get("verdict"),
        ),
        nextCursor: null,
        roster: { total: 3, submitted: 1, missing: 2 },
      }),
    );
  });
  const user = userEvent.setup();
  render(<LabSubmissionsPage session={session} labId="lab-a" />);
  expect(
    await screen.findByRole("link", { name: "Mở lần nộp trước" }),
  ).toHaveAttribute("href", "#/labs/lab-a?submission=old");
  expect(screen.getByText("Chưa nộp", { selector: "dt" })).toBeVisible();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Kết quả" }),
    "AC",
  );
  expect(
    await screen.findByRole("link", { name: "Mở lần nộp trước" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("link", { name: "Mở lần nộp hiện tại" }),
  ).not.toBeInTheDocument();
  expect(queries.at(-1)?.get("verdict")).toBe("AC");
});
