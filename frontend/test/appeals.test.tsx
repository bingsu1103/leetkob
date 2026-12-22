import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { AppealDetailPage, AppealsPage } from "../src/AppealsPage.js";
import { MyGradesPage } from "../src/MyGradesPage.js";
import type { Appeal, StudentGrade } from "../src/api.js";

const ta = { token: "ta:t-a", label: "Trợ giảng", role: "ta" } as const;
const student = {
  token: "student:s-a",
  label: "Sinh viên",
  role: "student",
} as const;
const publishedAt = "2026-11-25T00:00:00.000Z";
const updatedAt = "2026-11-26T00:00:00.000Z";
const pending: Appeal = {
  id: "appeal-a",
  classId: "class-a",
  labId: "lab-a",
  studentId: "s-a",
  submissionId: "submission-a",
  constraintId: "rule-a",
  deduction: {
    constraint: "rule-a",
    deduction: 3,
    description: "Dùng đúng thuật toán",
    evidence: [{ line: 2, text: "synthetic source" }],
    reason: "Thuật toán bị đánh giá chưa đúng.",
  },
  reason: "Hãy kiểm tra lại mã nguồn.",
  state: "pending",
  decision: null,
  version: 1,
  filedAt: publishedAt,
  appealDeadline: "2026-12-02T00:00:00.000Z",
};
const accepted: Appeal = {
  ...pending,
  state: "accepted",
  version: 3,
  decision: {
    reason: "Bỏ khoản trừ sau khi kiểm tra.",
    previousScore: 6,
    score: 9,
    gradeRevision: 2,
  },
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the TA decision draft after a conflict and retries against the refreshed appeal version", async () => {
  const bodies: unknown[] = [];
  let reads = 0;
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path === "/appeals/appeal-a" && init.method === "GET") {
      reads++;
      return Promise.resolve(
        Response.json({ ...pending, version: reads > 1 ? 2 : 1 }),
      );
    }
    expect(path).toBe("/appeals/appeal-a/decision");
    if (typeof init.body !== "string")
      throw new Error("Expected an appeal decision payload");
    bodies.push(JSON.parse(init.body) as unknown);
    if (bodies.length === 1)
      return Promise.resolve(
        Response.json(
          { type: "https://leetkob.example/problems/stale-appeal" },
          {
            status: 409,
            headers: { "content-type": "application/problem+json" },
          },
        ),
      );
    return Promise.resolve(Response.json(accepted));
  });
  const user = userEvent.setup();
  render(<AppealDetailPage session={ta} id="appeal-a" />);
  expect(await screen.findByText(pending.reason)).toBeVisible();
  expect(screen.getByText("2: synthetic source")).toBeVisible();
  const action = screen.getByRole("button", { name: "Lưu quyết định" });
  expect(action).toBeDisabled();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Quyết định" }),
    "accepted",
  );
  const reason = screen.getByRole("textbox", { name: "Lý do quyết định" });
  await user.type(reason, accepted.decision?.reason ?? "");
  await user.click(action);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Khiếu nại đã được cập nhật.",
  );
  await waitFor(() => expect(action).toBeEnabled());
  expect(reads).toBe(2);
  expect(reason).toHaveValue(accepted.decision?.reason);
  expect(screen.getByRole("combobox", { name: "Quyết định" })).toHaveValue(
    "accepted",
  );
  await user.click(action);
  expect(await screen.findByText("Điểm 6/10 → 9/10")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Lưu quyết định" }),
  ).not.toBeInTheDocument();
  expect(bodies).toEqual(
    [1, 2].map((expectedVersion) => ({
      expectedVersion,
      decision: "accepted",
      reason: accepted.decision?.reason,
    })),
  );
});

it("shows an accepted appeal and the resulting grade revision to the student", async () => {
  const revised: StudentGrade = {
    classId: "class-a",
    labId: "lab-a",
    studentId: "s-a",
    submissionId: "submission-a",
    title: "Mảng",
    score: 9,
    revision: 2,
    publishedAt,
    deductions: [
      {
        ...pending.deduction,
        constraint: "other",
        description: "Khoản trừ còn lại",
        deduction: 1,
      },
    ],
    history: [
      {
        revision: 1,
        previousScore: null,
        score: 6,
        reason: "Công bố điểm",
        decidedAt: publishedAt,
      },
      {
        revision: 2,
        previousScore: 6,
        score: 9,
        reason: "Bỏ khoản trừ sau khi kiểm tra.",
        decidedAt: updatedAt,
      },
    ],
  };
  vi.stubGlobal("fetch", (path: string) => {
    if (path === "/appeals/appeal-a")
      return Promise.resolve(Response.json(accepted));
    if (path.startsWith("/me/grades"))
      return Promise.resolve(
        Response.json({ items: [revised], nextCursor: null }),
      );
    return Promise.resolve(Response.json({ items: [], nextCursor: null }));
  });
  const detail = render(<AppealDetailPage session={student} id="appeal-a" />);
  expect(await screen.findByText("Điểm 6/10 → 9/10")).toBeVisible();
  expect(
    screen.queryByRole("combobox", { name: "Quyết định" }),
  ).not.toBeInTheDocument();
  detail.unmount();
  const user = userEvent.setup();
  render(<MyGradesPage session={student} />);
  await user.click(await screen.findByText(/Mảng/));
  expect(screen.getByText("9/10")).toBeVisible();
  expect(
    screen.getByRole("heading", { name: /Khoản trừ còn lại/ }),
  ).toBeVisible();
  expect(
    screen.queryByRole("heading", { name: /Dùng đúng thuật toán/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/6 → 9 · Bỏ khoản trừ sau khi kiểm tra/),
  ).toBeVisible();
});

it("lists the student's appeals and filters their states without exposing another class", async () => {
  const rejected = {
    ...pending,
    id: "appeal-r",
    state: "rejected",
    deduction: { ...pending.deduction, description: "Quy tắc đã bác" },
  };
  const stillOpen = {
    ...pending,
    id: "appeal-p",
    deduction: { ...pending.deduction, description: "Quy tắc đang chờ" },
  };
  const paths: string[] = [];
  vi.stubGlobal("fetch", (path: string) => {
    paths.push(path);
    return Promise.resolve(
      Response.json({
        items: [stillOpen, accepted, rejected],
        nextCursor: null,
      }),
    );
  });
  const user = userEvent.setup();
  render(<AppealsPage session={student} />);
  expect(
    await screen.findByRole("link", { name: "Quy tắc đang chờ" }),
  ).toHaveAttribute("href", "#/appeals/appeal-p");
  const filter = screen.getByRole("combobox", { name: "Trạng thái" });
  await user.selectOptions(filter, "accepted");
  expect(
    screen.getByRole("link", { name: "Dùng đúng thuật toán" }),
  ).toHaveAttribute("href", "#/appeals/appeal-a");
  expect(
    screen.queryByRole("link", { name: "Quy tắc đang chờ" }),
  ).not.toBeInTheDocument();
  await user.selectOptions(filter, "rejected");
  expect(screen.getByRole("link", { name: "Quy tắc đã bác" })).toBeVisible();
  expect(paths).toEqual(["/me/appeals"]);
});

it("asks a TA to select one of their classes before requesting its appeal inbox", async () => {
  const paths: string[] = [];
  vi.stubGlobal("fetch", (path: string) => {
    paths.push(path);
    return Promise.resolve(
      Response.json({
        items: path === "/classes" ? [{ id: "class-a", name: "Lớp A" }] : [],
        nextCursor: null,
      }),
    );
  });
  const inbox = render(<AppealsPage session={ta} />);
  expect(await screen.findByRole("link", { name: "Lớp A" })).toHaveAttribute(
    "href",
    "#/classes/class-a/appeals",
  );
  expect(paths).toEqual(["/classes"]);
  inbox.unmount();
  render(<AppealsPage session={ta} classId="class-a" />);
  expect(await screen.findByText("Chưa có khiếu nại phù hợp.")).toBeVisible();
  expect(paths).toEqual(["/classes", "/classes/class-a/appeals"]);
});

it("shows the decision to a waiting student without a reload, then stops asking", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let current = pending;
  let reads = 0;
  vi.stubGlobal("fetch", () => {
    reads += 1;
    return Promise.resolve(Response.json(current));
  });
  render(<AppealDetailPage session={student} id="appeal-a" />);
  expect(await screen.findByText(/Đang chờ ·/)).toBeInTheDocument();
  current = accepted;
  await vi.advanceTimersByTimeAsync(5000);
  expect(await screen.findByText(/Chấp nhận ·/)).toBeInTheDocument();
  expect(
    screen.getByText("Bỏ khoản trừ sau khi kiểm tra."),
  ).toBeInTheDocument();
  const settled = reads;
  await vi.advanceTimersByTimeAsync(15_000);
  expect(reads).toBe(settled);
});
