import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudentLab } from "../src/StudentLab.js";
import { SessionGate } from "../src/SessionGate.js";
import { profileSession, saveSession, submissionKey } from "../src/session.js";
import type { SessionProfile } from "../src/api.js";

const profile: SessionProfile = {
  id: "first",
  displayName: "Student",
  role: "student",
  expiresAt: "2099-01-01T00:00:00Z",
};
const session = profileSession(profile);
const lab = {
  id: "echo",
  title: "Echo",
  statement: "Repeat",
  deadline: "2030-01-01T00:00:02Z",
  constraints: [],
  publishedAt: null,
};
const editor = () => screen.getByLabelText("Mã nguồn C++17");
const edit = (value: string) =>
  fireEvent.change(editor(), { target: { value } });
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const stored = () => JSON.stringify(sessionStorage);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ items: [] }))),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sessionStorage.clear();
});
it("debounces per lab, flushes navigation, restores without submitting and deletes cleared source", () => {
  const page = render(<StudentLab session={session} lab={lab} />);
  edit("start");
  advance(800);
  edit("latest");
  advance(800);
  expect(stored()).not.toContain("latest");
  advance(200);
  expect(stored()).toContain("latest");
  expect(screen.getByText(/Đã lưu nháp/)).toBeVisible();
  edit("pagehide");
  fireEvent(window, new Event("pagehide"));
  expect(stored()).toContain("pagehide");
  edit("unmounted");
  page.unmount();
  const other = render(
    <StudentLab session={session} lab={{ ...lab, id: "other" }} />,
  );
  expect(editor()).toHaveValue("");
  other.unmount();
  render(<StudentLab session={session} lab={lab} />);
  expect(editor()).toHaveValue("unmounted");
  expect(screen.getByText(/Đã lưu nháp/)).toBeVisible();
  expect(fetch).not.toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ method: "POST" }),
  );
  expect(JSON.stringify(localStorage)).not.toContain("unmounted");
  edit("");
  expect(stored()).not.toContain("unmounted");
});
it("prevents an unmount flush from undoing logout", () => {
  saveSession(session);
  const page = render(<StudentLab session={session} lab={lab} />);
  edit("private draft");
  advance(1000);
  expect(stored()).toContain("private draft");
  edit("private draft 2");
  saveSession(undefined);
  page.unmount();
  advance(1000);
  expect(stored()).not.toContain("private draft");
});
it.each([401, 200])(
  "purges previous drafts on session restore with HTTP %i",
  async (status) => {
    saveSession(session);
    const page = render(<StudentLab session={session} lab={lab} />);
    edit("previous");
    page.unmount();
    expect(stored()).toContain("previous");
    vi.stubGlobal("fetch", () =>
      Promise.resolve(Response.json({ ...profile, id: "second" }, { status })),
    );
    await act(() => {
      render(<SessionGate>{() => <div />}</SessionGate>);
      return Promise.resolve();
    });
    expect(stored()).not.toContain("previous");
  },
);
it("warns when storage is blocked and allows submission", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  render(<StudentLab session={session} lab={lab} />);
  edit("code");
  advance(1000);
  expect(screen.getByText(/Không thể lưu nháp/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Nộp bài" })).toBeEnabled();
});
it("updates time remaining without blocking retries after the local deadline", () => {
  render(<StudentLab session={session} lab={lab} />);
  edit("code");
  expect(screen.getByRole("timer")).toHaveTextContent("00:00:02");
  advance(2000);
  expect(screen.getByRole("timer")).toHaveTextContent("Đã hết hạn");
  expect(screen.getByRole("button", { name: "Nộp bài" })).toBeEnabled();
});
it("preserves existing code on cancellation or unreadable files", async () => {
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValue(true);
  render(<StudentLab session={session} lab={lab} />);
  edit("mine");
  async function upload(bytes: number[]) {
    await act(() => {
      fireEvent.change(screen.getByLabelText(/Tải tệp/), {
        target: {
          files: [
            {
              name: "new.cpp",
              size: bytes.length,
              arrayBuffer: () => Promise.resolve(new Uint8Array(bytes).buffer),
            },
          ],
        },
      });
      return Promise.resolve();
    });
  }
  await upload([65]);
  expect(confirm).toHaveBeenCalledOnce();
  expect(editor()).toHaveValue("mine");
  await upload([255]);
  expect(editor()).toHaveValue("mine");
  expect(screen.getByRole("alert")).toHaveTextContent("Không đọc được tệp");
  await upload([66]);
  expect(editor()).toHaveValue("B");
});

it("saves after restoring a legacy session and forgets unsaved edits upon expiry", () => {
  sessionStorage.setItem("leetkob:token", "student:legacy");
  render(
    <SessionGate>
      {(current) => <StudentLab session={current} lab={lab} />}
    </SessionGate>,
  );
  edit("legacy source");
  advance(1000);
  expect(stored()).toContain("legacy source");
  expect(Object.keys(sessionStorage).join()).not.toContain("student:legacy");
  edit("legacy source changed");
  fireEvent(window, new Event("leetkob:session-expired"));
  advance(1000);
  expect(stored()).not.toContain("legacy source");
});

it("shows AC separately from the official grade and only discloses verdicts", async () => {
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      path.endsWith("/grade")
        ? new Response(null, { status: 404 })
        : Response.json(
            path === "/submissions/work"
              ? {
                  id: "work",
                  status: "judged",
                  result: {
                    verdict: "AC",
                    tests: [
                      {
                        verdict: "AC",
                        input: "private input",
                        expectedOutput: "private output",
                      },
                    ],
                  },
                }
              : { items: [] },
          ),
    ),
  );
  await act(() => {
    render(<StudentLab session={session} lab={lab} initialReceipt="work" />);
    return Promise.resolve();
  });
  expect(screen.getByText(/AC chỉ xác nhận/)).toHaveTextContent(
    "Điểm chính thức",
  );
  expect(screen.getByText(/Test 1/)).toHaveTextContent("AC");
  expect(screen.queryByText(/private/)).toBeNull();
});

it("ignores a late file read after leaving the lab", async () => {
  const page = render(<StudentLab session={session} lab={lab} />);
  edit("keep me");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const file = {
    name: "late.cpp",
    size: 1,
    arrayBuffer: () => Promise.resolve(new Uint8Array([65]).buffer),
  };
  fireEvent.change(screen.getByLabelText(/Tải tệp/), {
    target: { files: [file] },
  });
  page.unmount();
  await Promise.resolve();
  advance(1000);
  expect(stored()).toContain("keep me");
});

it("does not silently restore stale code after a failed update", () => {
  const page = render(<StudentLab session={session} lab={lab} />);
  edit("old draft");
  advance(1000);
  expect(stored()).toContain("old draft");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  edit("new text");
  advance(1000);
  expect(screen.getByText(/Không thể lưu nháp/)).toBeVisible();
  expect(editor()).toHaveValue("new text");
  page.unmount();
  expect(stored()).not.toContain("old draft");
});
it("expires the workspace if the same account signs in again elsewhere", async () => {
  let current = profile;
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(current)));
  await act(async () => {
    render(<SessionGate>{() => <p>Workspace</p>}</SessionGate>);
    await Promise.resolve();
  });
  expect(screen.getByText("Workspace")).toBeVisible();
  current = { ...profile, expiresAt: "2099-01-02T00:00:00Z" };
  await act(async () => {
    fireEvent(window, new Event("focus"));
    await Promise.resolve();
  });
  expect(screen.queryByText("Workspace")).toBeNull();
});
it("keeps pending submission source only until the current sign-in ends", () => {
  saveSession(session);
  const key = submissionKey(session, lab.id, "previous");
  saveSession(session);
  expect(submissionKey(session, lab.id, "previous")).toBe(key);
  saveSession({ ...session, expiresAt: "2099-01-02T00:00:00Z" });
  expect(stored()).not.toContain("previous");
});

it("shows days separately when a deadline is more than a day away", () => {
  render(
    <StudentLab
      session={session}
      lab={{ ...lab, deadline: "2030-01-04T02:00:02Z" }}
    />,
  );
  expect(screen.getByRole("timer")).toHaveTextContent("Còn 3 ngày 02:00:02");
});
