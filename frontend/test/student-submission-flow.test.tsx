import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudentLab } from "../src/StudentLab.js";
import {
  profileSession,
  rememberAttempt,
  saveSession,
  sessionScope,
} from "../src/session.js";
import type { Lab, MySubmissionSummary } from "../src/api.js";

const session = profileSession({
  id: "flow",
  role: "student",
  displayName: "Student",
  expiresAt: "2099-01-01T00:00:00Z",
});
const lab: Lab = {
  id: "sum",
  title: "Sum",
  deadline: "2030-01-02T00:00:00Z",
  statement: "Sum",
  publishedAt: null,
  constraints: [{ id: "C1", text: "Use a loop", deduction: 2 }],
};
const historyPath = "/labs/sum/my-submissions";
const submitPath = "/labs/sum/submissions";
const failure = (status: number) => new Response(null, { status });
const judged = (id: string, verdict: "AC" | "WA") =>
  Response.json({
    id,
    status: "judged",
    result: { verdict, tests: [{ verdict }] },
  });
const editor = () => screen.getByLabelText("Mã nguồn C++17");
const submit = () => screen.getByRole("button", { name: "Nộp bài" });
const tick = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
function serve(
  route: (path: string, init: RequestInit) => Response | Promise<Response>,
) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) =>
    Promise.resolve(route(path, init)),
  );
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
});
afterEach(() => {
  cleanup();
  saveSession(undefined);
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps the payload and retry key after an uncertain receipt, then rotates after rejection and follows the accepted job", async () => {
  const keys: (string | null)[] = [];
  const bodies: unknown[] = [];
  let polls = 0;
  serve((path, init) => {
    if (path === submitPath) {
      keys.push(new Headers(init.headers).get("Idempotency-Key"));
      bodies.push(init.body);
      if (keys.length === 1) return Promise.reject(new Error("offline"));
      if (keys.length === 2) return failure(409);
      return Response.json({ id: "one", status: "queued" }, { status: 202 });
    }
    if (path === "/submissions/one") {
      polls++;
      if (polls === 1) return failure(503);
      if (polls === 2) return Response.json({ id: "one", status: "running" });
      return judged("one", "WA");
    }
    if (path === historyPath) return Response.json({ items: [] });
    return failure(404);
  });
  render(<StudentLab session={session} lab={lab} />);
  await tick();
  const source = "int main() {}";
  fireEvent.change(editor(), { target: { value: source } });
  fireEvent.click(submit());
  expect(screen.getByRole("button", { name: /Đang nộp/ })).toBeDisabled();
  await tick();
  expect(screen.getByRole("alert")).toHaveTextContent("Không kết nối");
  expect(editor()).toHaveValue(source);
  fireEvent.click(submit());
  await tick();
  expect(screen.getByRole("alert")).toHaveTextContent("Máy chủ từ chối");
  fireEvent.click(submit());
  await tick();
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[1]);
  expect(bodies).toEqual(Array(3).fill(JSON.stringify({ source })));
  expect(screen.getByText("Đang xếp hàng")).toBeVisible();
  expect(screen.getByText(/Mất kết nối/)).toBeVisible();
  await tick(1000);
  expect(screen.getByText("Đang chấm")).toBeVisible();
  expect(screen.queryByText(/Mất kết nối/)).toBeNull();
  await tick(1000);
  expect(screen.getByText("Sai kết quả")).toBeVisible();
  await tick(5000);
  expect(polls).toBe(3);
});

it("uses the selected server receipt, retries grades, and removes the score when reviewing a previous attempt", async () => {
  const latest: MySubmissionSummary = {
    id: "latest",
    labId: lab.id,
    title: lab.title,
    status: "judged",
    verdict: "AC",
    submittedAt: "2030-01-01T00:00:00Z",
    isCounted: true,
  };
  const previous: MySubmissionSummary = {
    ...latest,
    id: "old",
    verdict: "WA",
    submittedAt: null,
    isCounted: false,
  };
  let grades = 0;
  let oldGrades = 0;
  let labs = 0;
  serve((path) => {
    switch (path) {
      case historyPath:
        return Response.json({ items: [latest, previous] });
      case "/submissions/latest":
        return judged("latest", "AC");
      case "/submissions/old":
        return judged("old", "WA");
      case "/submissions/latest/grade":
        if (++grades === 1) return failure(503);
        return Response.json({
          submissionId: "latest",
          score: 8,
          deductions: [
            {
              constraint: "C1",
              description: "Loop required",
              reason: "Recursion instead",
              deduction: 2,
              evidence: [{ line: 4, text: "  call();  " }],
            },
          ],
        });
      case "/submissions/old/grade":
        oldGrades++;
        return failure(404);
      case "/labs/sum":
        if (++labs === 1) return failure(503);
        return Response.json({ ...lab, publishedAt: "2030-01-02T00:00:00Z" });
      default:
        return failure(404);
    }
  });
  render(<StudentLab session={session} lab={lab} />);
  await tick();
  expect(screen.getByText("Chấp nhận")).toBeVisible();
  expect(screen.getByText(/Chưa tải được điểm/)).toBeVisible();
  await tick(5000);
  expect(screen.getByText("8/10")).toBeVisible();
  expect(screen.getByText("Recursion instead")).toBeVisible();
  expect(screen.getByText("4: call();")).toBeVisible();
  expect(screen.getByText("Recursion instead").closest("li")).toHaveTextContent(
    "−2 điểm",
  );
  const choices = screen.getAllByRole("button", { name: "Xem kết quả" });
  fireEvent.click(choices[1]!);
  await tick();
  expect(screen.getByText("Sai kết quả")).toBeVisible();
  expect(screen.queryByText("8/10")).toBeNull();
  expect(screen.getByText(/Điểm hiện ở đây/)).toBeVisible();
  await tick(5000);
  expect(screen.getByText(/Chỉ lần nộp cuối/)).toBeVisible();
  await tick(5000);
  expect(oldGrades).toBe(3);
});

it("falls back to remembered receipts during an outage and stops polling missing receipts", async () => {
  const scope = sessionScope(session);
  rememberAttempt(scope, lab.id, "older");
  rememberAttempt(scope, lab.id, "newer");
  let missing = 0;
  let pending = 0;
  serve((path) => {
    if (path === "/submissions/newer") {
      missing++;
      return failure(404);
    }
    if (path === "/submissions/older") {
      pending++;
      return Response.json({ id: "older", status: "running" });
    }
    return failure(503);
  });
  const view = render(<StudentLab session={session} lab={lab} />);
  await tick();
  expect(screen.getByText(/Máy chủ từ chối/)).toBeVisible();
  fireEvent.click(screen.getByTitle("newer"));
  await tick(3000);
  expect(missing).toBe(1);
  fireEvent.click(screen.getByTitle("older"));
  await tick();
  expect(screen.queryByText(/Máy chủ từ chối/)).toBeNull();
  expect(screen.getByText("Đang chấm")).toBeVisible();
  view.unmount();
  await tick(3000);
  expect(pending).toBe(1);
});

it("rejects oversized UTF-8 and invalid files while leaving the draft and deadline retry available", async () => {
  serve(() => Response.json({ items: [] }));
  render(
    <StudentLab
      session={session}
      lab={{ ...lab, deadline: "2029-12-31T00:00:00Z" }}
    />,
  );
  await tick();
  expect(screen.getByRole("timer")).toHaveTextContent("Đã hết hạn");
  fireEvent.change(editor(), { target: { value: "ệ".repeat(22000) } });
  expect(submit()).toBeDisabled();
  fireEvent.change(editor(), { target: { value: "original" } });
  for (const file of [
    { name: "large.cpp", size: 65537 },
    { name: "other.txt", size: 1 },
  ]) {
    fireEvent.change(screen.getByLabelText(/Tải tệp/), {
      target: { files: [file] },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Chọn tệp .cpp");
    expect(editor()).toHaveValue("original");
  }
  expect(submit()).toBeEnabled();
});

it.each([200, 503])(
  "ignores late HTTP %i for a deep-linked receipt after switching to the latest result",
  async (status) => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const latest: MySubmissionSummary = {
      id: "latest",
      labId: lab.id,
      title: lab.title,
      status: "judged",
      verdict: "WA",
      submittedAt: null,
      isCounted: true,
    };
    serve((path) => {
      if (path === historyPath)
        return Response.json({
          items: [
            latest,
            { ...latest, id: "old", verdict: "AC", isCounted: false },
          ],
        });
      if (path === "/submissions/old") return pending;
      if (path === "/submissions/latest") return judged("latest", "WA");
      return failure(404);
    });
    render(<StudentLab session={session} lab={lab} initialReceipt="old" />);
    await tick();
    const choices = screen.getAllByRole("button", { name: "Xem kết quả" });
    expect(choices[1]).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(choices[0]!);
    await tick();
    expect(screen.getByText("Sai kết quả")).toBeVisible();
    finish(status === 200 ? judged("old", "AC") : failure(status));
    await tick();
    expect(screen.getByText("Sai kết quả")).toBeVisible();
    expect(screen.queryByText(/Mất kết nối/)).toBeNull();
  },
);
