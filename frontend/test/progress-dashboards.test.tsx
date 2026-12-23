import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudentDashboard } from "../src/StudentDashboard.js";
import { TaDashboard } from "../src/TaDashboard.js";
import type { ClassProgressData, StudentLabProgress } from "../src/api.js";

const student = { token: "", label: "Sinh viên", role: "student" } as const;
const ta = { token: "", label: "Trợ giảng", role: "ta" } as const;
const soon = new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString();
const far = new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString();
const past = "2026-01-01T00:00:00.000Z";

const lab = (
  labId: string,
  attempt: StudentLabProgress["attempt"],
  status: StudentLabProgress["status"] = "open",
): StudentLabProgress => ({
  labId,
  classId: "class-a",
  title: `Bài ${labId}`,
  deadline: status === "open" ? far : past,
  status,
  attempt,
});
let openLabs: object[];
let mine: StudentLabProgress[] | undefined;
let reads: number;
let classData: Record<string, ClassProgressData | undefined>;

beforeEach(() => {
  reads = 0;
  openLabs = [];
  mine = [
    lab("moi", "missing"),
    lab("cho", "pending"),
    lab("sai", "not-accepted"),
    lab("dung", "accepted"),
    lab("cu", "not-accepted", "closed"),
  ];
  classData = {
    "class-a": {
      students: [
        { id: "s1", displayName: "Nguyễn An", submitted: 3, accepted: 2 },
        { id: "s2", displayName: "Trần Bình", submitted: 0, accepted: 0 },
      ],
      labs: [
        {
          labId: "l1",
          title: "Quá hạn",
          deadline: past,
          status: "closed",
          missing: ["s2"],
        },
        {
          labId: "l2",
          title: "Gần hạn",
          deadline: soon,
          status: "open",
          missing: ["s1", "s2"],
        },
        {
          labId: "l3",
          title: "Còn lâu",
          deadline: far,
          status: "open",
          missing: [],
        },
      ],
    },
    "class-b": { students: [], labs: [] },
  };
  vi.stubGlobal("fetch", (path: string) => {
    const json = (body: unknown) =>
      Promise.resolve(
        body ? Response.json(body) : new Response(null, { status: 503 }),
      );
    if (path === "/me/progress") {
      reads += 1;
      return json(mine && { items: mine });
    }
    if (path === "/classes")
      return json({
        items: [
          { id: "class-a", name: "Lớp A", termId: "t", status: "active" },
          { id: "class-b", name: "Lớp B", termId: "t", status: "active" },
        ],
        nextCursor: null,
      });
    if (path.startsWith("/me/labs"))
      return json({ items: openLabs, nextCursor: null });
    if (path === "/labs/cho/my-submissions")
      return json({
        items: [
          {
            id: "s",
            labId: "cho",
            title: "Bài cho",
            submittedAt: past,
            status: "queued",
            isCounted: true,
          },
        ],
        nextCursor: null,
      });
    if (path === "/me/ta-dashboard")
      return json({
        classes: [
          { id: "class-a", name: "Lớp A" },
          { id: "class-b", name: "Lớp B" },
        ],
        upcomingLabs: [],
        countsByLab: [
          {
            labId: "l1",
            classId: "class-a",
            title: "Quá hạn",
            deadline: past,
            submitted: 1,
            missing: 1,
            attempts: 2,
            requiredPending: 0,
            unsure: 0,
            judgingPending: 4,
          },
        ],
      });
    const classId = /^\/classes\/(.+)\/progress$/.exec(path)?.[1] ?? "";
    return json(classData[classId]);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const classItem = async (name: string) => {
  const item = (await screen.findByRole("link", { name })).closest("li");
  if (!item) throw new Error("Expected a class entry");
  return within(item);
};

it("shows submitted and accepted progress and groups each class's labs", async () => {
  render(<StudentDashboard session={student} />);
  const first = await classItem("Lớp A");
  const submitted = await first.findByRole("progressbar", { name: "Đã nộp" });
  expect(submitted).toHaveAttribute("value", "4");
  expect(submitted).toHaveAttribute("max", "5");
  expect(first.getByText("4/5 (80%)")).toBeVisible();
  expect(first.getByText("1/5 (20%)")).toBeVisible();
  for (const [group, title] of [
    ["Chưa nộp (1)", "Bài moi"],
    ["Đang chờ hoặc đang chấm (1)", "Bài cho"],
    ["Đã chấm, chưa AC (2)", "Bài sai"],
    ["Đã AC (1)", "Bài dung"],
  ] as const) {
    const section = first.getByText(group).closest("details");
    if (!section) throw new Error("Expected a group");
    expect(
      within(section).getByRole("link", {
        name: new RegExp(title),
        hidden: true,
      }),
    ).toBeInTheDocument();
  }
  expect(
    first.getByRole("link", { name: "Bài sai, làm lại", hidden: true }),
  ).toHaveAttribute("href", "#/labs/sai");
  expect(
    first.getByRole("link", { name: "Bài cu, xem kết quả", hidden: true }),
  ).toHaveAttribute("href", "#/labs/cu/history");
  expect((await classItem("Lớp B")).getByText("Chưa có bài tập")).toBeVisible();
  expect(screen.getByRole("link", { name: "Điểm của tôi" })).toHaveAttribute(
    "href",
    "#/me/grades",
  );
});

it("refreshes when a pending result arrives and when the student returns", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<StudentDashboard session={student} />);
  const first = await classItem("Lớp A");
  expect(await first.findByText("1/5 (20%)")).toBeVisible();
  mine = mine?.map((item) =>
    item.attempt === "pending" ? { ...item, attempt: "accepted" } : item,
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(await first.findByText("2/5 (40%)")).toBeVisible();
  const settled = reads;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(reads).toBe(settled);

  mine = mine?.map((item) => ({ ...item, attempt: "accepted" }));
  fireEvent.focus(window);
  await waitFor(() =>
    expect(first.getByRole("progressbar", { name: "Đạt AC" })).toHaveAttribute(
      "value",
      "5",
    ),
  );
});

it("keeps the upcoming list in step with a new result", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  openLabs = [
    {
      id: "cho",
      classId: "class-a",
      title: "Bài cho",
      deadline: far,
      status: "open",
    },
  ];
  render(<StudentDashboard session={student} />);
  const upcoming = within(
    await screen.findByRole("list", { name: "Lab sắp đến hạn" }),
  );
  expect(await upcoming.findByText("Đang xếp hàng")).toBeVisible();
  expect(upcoming.getByText(/20\d\d/)).toHaveTextContent(/GMT|UTC/);
  mine = mine?.map((item) =>
    item.labId === "cho" ? { ...item, attempt: "not-accepted" } : item,
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(await upcoming.findByText("Chưa AC")).toBeVisible();
  mine = mine?.map((item) => ({ ...item, attempt: "accepted" }));
  fireEvent.focus(window);
  expect(await upcoming.findByText("AC")).toBeVisible();
});

it("keeps the classes readable and retries progress after a failure", async () => {
  const saved = mine;
  mine = undefined;
  const user = userEvent.setup();
  render(<StudentDashboard session={student} />);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("link", { name: "Lớp A" })).toBeVisible();
  expect(screen.queryByText("Chưa có bài tập")).toBeNull();
  mine = saved;
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByText("4/5 (80%)")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows a TA every student and who still has to submit", async () => {
  const user = userEvent.setup();
  render(<TaDashboard session={ta} />);
  const students = await screen.findByRole("table", {
    name: "Tiến độ từng sinh viên",
  });
  expect(
    within(students).getByRole("row", { name: /Nguyễn An/ }),
  ).toHaveTextContent("Nguyễn An3/32067%");
  expect(
    within(students).getByRole("row", { name: /Trần Bình/ }),
  ).toHaveTextContent("Trần Bình0/3030%");
  const labs = screen.getByRole("table", { name: "Tiến độ từng lab" });
  const overdue = within(labs).getByRole("row", { name: /Quá hạn/ });
  expect(overdue).toHaveTextContent("1/2 (50%)");
  expect(overdue).toHaveTextContent("Trần Bình");
  expect(overdue).not.toHaveTextContent("Nguyễn An");

  const titles = () =>
    within(screen.getByRole("table", { name: "Tiến độ từng lab" }))
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getByRole("link").textContent);
  expect(titles()).toEqual(["Quá hạn", "Gần hạn", "Còn lâu"]);
  await user.selectOptions(screen.getByLabelText("Lọc lab"), "soon");
  expect(titles()).toEqual(["Gần hạn"]);
  await user.selectOptions(screen.getByLabelText("Lọc lab"), "overdue");
  expect(titles()).toEqual(["Quá hạn"]);

  expect(screen.getByRole("link", { name: "4" })).toHaveAttribute(
    "href",
    "#/labs/l1/submissions",
  );
  await user.selectOptions(screen.getByLabelText("Lớp"), "class-b");
  expect(await screen.findByText("Lớp chưa có sinh viên.")).toBeVisible();
  expect(screen.getByText("Lớp chưa có lab.")).toBeVisible();
});

it("retries class progress without hiding the rest of the TA overview", async () => {
  const saved = classData["class-a"];
  classData["class-a"] = undefined;
  const user = userEvent.setup();
  render(<TaDashboard session={ta} />);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Theo dõi bài nộp" }),
  ).toBeVisible();
  classData["class-a"] = saved;
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(
    await screen.findByText("Trần Bình", { selector: "th" }),
  ).toBeVisible();
});
