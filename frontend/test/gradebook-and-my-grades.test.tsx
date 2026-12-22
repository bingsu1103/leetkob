import { Blob as NodeBlob } from "node:buffer";
import { URL as NodeURL } from "node:url";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { GradebookPage } from "../src/GradebookPage.js";
import { MyGradesPage } from "../src/MyGradesPage.js";
import type { StudentGrade } from "../src/api.js";

const student = {
  token: "student:s-a",
  label: "Sinh viên",
  role: "student",
} as const;
const ta = { token: "ta:t-a", label: "Trợ giảng", role: "ta" } as const;
const publishedAt = new Date(Date.now() - 60_000).toISOString();
const first = {
  constraint: "first",
  description: "Quy tắc thứ nhất",
  deduction: 3,
  evidence: [{ line: 2, text: "synthetic source" }],
  reason: "Giải thích khoản thứ nhất.",
};
const second = {
  ...first,
  constraint: "second",
  description: "Quy tắc thứ hai",
  deduction: 1,
  reason: "Giải thích khoản thứ hai.",
};
const grade: StudentGrade = {
  submissionId: "submission-a",
  labId: "lab-a",
  classId: "class-a",
  title: "Echo published",
  score: 6,
  revision: 1,
  studentId: "s-a",
  publishedAt,
  deductions: [first, second],
  history: [
    {
      revision: 1,
      previousScore: null,
      score: 6,
      reason: "Công bố điểm",
      decidedAt: publishedAt,
    },
  ],
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the two submitted appeals attached to their individual deductions", async () => {
  const posts: { url: string; reason: unknown }[] = [];
  let projection = grade;
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path === "/classes")
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    if (path.startsWith("/me/grades"))
      return Promise.resolve(
        Response.json({ items: [projection], nextCursor: null }),
      );
    const constraint = /deductions\/([^/]+)/.exec(path)?.[1];
    if (typeof init.body !== "string")
      throw new Error("Expected an appeal payload");
    const payload = JSON.parse(init.body) as { reason: unknown };
    posts.push({ url: path, reason: payload.reason });
    return Promise.resolve(
      Response.json({ id: `appeal-${constraint}` }, { status: 201 }),
    );
  });
  const user = userEvent.setup();
  const original = render(<MyGradesPage session={student} />);
  await user.click(await screen.findByText(/Echo published/));
  const group = (name: string) => {
    const node = screen
      .getByRole("heading", { name: new RegExp(name) })
      .closest("section");
    if (!node) throw new Error("Expected a deduction group");
    return within(node);
  };
  const firstGroup = group(first.description);
  await user.click(
    firstGroup.getByRole("button", { name: "Khiếu nại khoản trừ" }),
  );
  expect(
    firstGroup.getByRole("button", { name: "Gửi khiếu nại" }),
  ).toBeDisabled();
  await user.type(
    firstGroup.getByRole("textbox", { name: "Lý do khiếu nại" }),
    "Kiểm tra lần thứ nhất.",
  );
  await user.click(firstGroup.getByRole("button", { name: "Gửi khiếu nại" }));
  expect(
    await firstGroup.findByRole("link", { name: "Đã gửi khiếu nại" }),
  ).toHaveAttribute("href", "#/appeals/appeal-first");
  const secondGroup = group(second.description);
  await user.click(
    secondGroup.getByRole("button", { name: "Khiếu nại khoản trừ" }),
  );
  await user.type(
    secondGroup.getByRole("textbox", { name: "Lý do khiếu nại" }),
    "Kiểm tra lần thứ hai.",
  );
  await user.click(secondGroup.getByRole("button", { name: "Gửi khiếu nại" }));
  expect(
    await secondGroup.findByRole("link", { name: "Đã gửi khiếu nại" }),
  ).toHaveAttribute("href", "#/appeals/appeal-second");
  expect(
    firstGroup.getByRole("link", { name: "Đã gửi khiếu nại" }),
  ).toHaveAttribute("href", "#/appeals/appeal-first");
  expect(posts).toEqual([
    {
      url: "/submissions/submission-a/deductions/first/appeals",
      reason: "Kiểm tra lần thứ nhất.",
    },
    {
      url: "/submissions/submission-a/deductions/second/appeals",
      reason: "Kiểm tra lần thứ hai.",
    },
  ]);
  projection = {
    ...grade,
    appeals: { first: "appeal-first", second: "appeal-second" },
  };
  original.unmount();
  render(<MyGradesPage session={student} />);
  await user.click(await screen.findByText(/Echo published/));
  expect(
    screen
      .getAllByRole("link", { name: "Đã gửi khiếu nại" })
      .map((entry) => entry.getAttribute("href")),
  ).toEqual(["#/appeals/appeal-first", "#/appeals/appeal-second"]);
  expect(
    screen.queryByRole("button", { name: "Khiếu nại khoản trừ" }),
  ).not.toBeInTheDocument();
});

it("keeps the selected lab when retrying a gradebook CSV export", async () => {
  const exports: string[] = [];
  // jsdom lacks object URLs, so use Node's native implementation.
  class DownloadUrl extends URL {
    static override createObjectURL(blob: Blob) {
      if (!(blob instanceof NodeBlob))
        throw new Error("Expected a native response Blob");
      return NodeURL.createObjectURL(blob);
    }

    static override revokeObjectURL(url: string) {
      NodeURL.revokeObjectURL(url);
    }
  }
  vi.stubGlobal("URL", DownloadUrl);
  vi.stubGlobal("fetch", (path: string) => {
    const url = new URL(path, "https://local.test");
    if (url.pathname.endsWith("/labs")) {
      expect(url.searchParams.get("status")).toBe("published");
      return Promise.resolve(
        Response.json({
          items: [
            { id: "lab-a", title: "Mảng" },
            { id: "lab-b", title: "Cây" },
          ],
          nextCursor: null,
        }),
      );
    }
    if (url.pathname.endsWith("/gradebook.csv")) {
      exports.push(path);
      if (exports.length === 1)
        return Promise.resolve(new Response(null, { status: 503 }));
      const contents = "student,grade\nfixture,9";
      const response = new Response(contents, {
        headers: { "content-type": "text/csv" },
      });
      Object.defineProperty(response, "blob", {
        value: () =>
          Promise.resolve(new NodeBlob([contents], { type: "text/csv" })),
      });
      return Promise.resolve(response);
    }
    const filtered = url.searchParams.get("labId");
    return Promise.resolve(
      Response.json({
        items: [
          {
            ...grade,
            studentName: "Sinh viên tổng hợp",
            title: filtered ? "Cây" : "Mảng",
            score: filtered ? 9 : 6,
          },
        ],
        nextCursor: null,
      }),
    );
  });
  const user = userEvent.setup();
  render(<GradebookPage classId="class-a" session={ta} />);
  expect(await screen.findByRole("cell", { name: "6/10" })).toBeVisible();
  const filter = screen.getByRole("combobox", { name: "Lab" });
  await user.selectOptions(
    filter,
    await screen.findByRole("option", { name: "Cây" }),
  );
  expect(await screen.findByRole("cell", { name: "9/10" })).toBeVisible();
  const download = screen.getByRole("button", { name: "Tải CSV" });
  await user.click(download);
  expect(await screen.findByRole("alert")).toHaveTextContent(/Hãy thử lại/);
  expect(filter).toHaveValue("lab-b");
  await user.click(download);
  await waitFor(() => expect(download).toBeEnabled());
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(exports).toEqual(
    Array.from(
      { length: 2 },
      () => "/classes/class-a/gradebook.csv?labId=lab-b",
    ),
  );
});

it("shows only the class-filtered published grade and keeps an expired deduction read-only", async () => {
  const query: string[] = [];
  const oldGrade = {
    ...grade,
    publishedAt: "2025-12-01T00:00:00.000Z",
    deductions: [first],
  };
  vi.stubGlobal("fetch", (path: string) => {
    if (path === "/classes")
      return Promise.resolve(
        Response.json({
          items: [{ id: "class-a", name: "Lớp A" }],
          nextCursor: null,
        }),
      );
    if (path.startsWith("/me/appeals"))
      return Promise.resolve(Response.json({ items: [], nextCursor: null }));
    query.push(path);
    return Promise.resolve(
      Response.json({
        items: path.includes("classId=class-a") ? [oldGrade] : [],
        nextCursor: null,
      }),
    );
  });
  const user = userEvent.setup();
  render(<MyGradesPage session={student} />);
  expect(await screen.findByText("Chưa có điểm được công bố.")).toBeVisible();
  expect(screen.queryByText(first.reason)).not.toBeInTheDocument();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Lớp" }),
    await screen.findByRole("option", { name: "Lớp A" }),
  );
  await user.click(await screen.findByText(/Echo published/));
  expect(screen.getByText(first.reason)).toBeVisible();
  expect(screen.getByText("2: synthetic source")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Khiếu nại khoản trừ" }),
  ).not.toBeInTheDocument();
  expect(query).toEqual(["/me/grades", "/me/grades?classId=class-a"]);
});

it("shows an accepted appeal's new grade without a reload and keeps its link", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let current: StudentGrade = {
    ...grade,
    appeals: { first: "appeal-first", second: "appeal-second" },
  };
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      Response.json({
        items: path.startsWith("/me/grades") ? [current] : [],
        nextCursor: null,
      }),
    ),
  );
  render(<MyGradesPage session={student} />);
  expect(await screen.findByText("6/10")).toBeInTheDocument();
  current = {
    ...current,
    score: 9,
    revision: 2,
    deductions: [second],
    history: [
      ...grade.history,
      {
        revision: 2,
        previousScore: 6,
        score: 9,
        reason: "Khoản trừ không đúng.",
        decidedAt: new Date().toISOString(),
      },
    ],
  };
  await vi.advanceTimersByTimeAsync(5000);
  expect(await screen.findByText("9/10")).toBeInTheDocument();
  expect(screen.getByText(/Khoản trừ không đúng/)).toBeInTheDocument();
  expect(
    screen.getByRole("link", {
      name: "Khoản trừ đã gỡ, xem khiếu nại",
      hidden: true,
    }),
  ).toHaveAttribute("href", "#/appeals/appeal-first");
  expect(
    screen.getByRole("link", { name: "Đã gửi khiếu nại", hidden: true }),
  ).toHaveAttribute("href", "#/appeals/appeal-second");
});
