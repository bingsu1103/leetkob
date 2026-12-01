import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ReviewLab } from "../src/ReviewLab.js";
import type { Lab, PublicationReadiness, ReviewItem } from "../src/api.js";

const session = {
  token: "ta:fixture-ta",
  role: "ta",
  label: "Trợ giảng thử",
} as const;
const lab: Lab = {
  id: "fixture-lab",
  title: "Bài Echo",
  statement: "In lại số đã đọc.",
  deadline: "2026-12-01T09:00:00.000Z",
  constraints: [],
  publishedAt: null,
};
const labPath = "/labs/fixture-lab";
const queuePath = `${labPath}/reviews`;
const currentPath = `${queuePath}/current-attempt`;
const publishedAt = "2026-12-01T10:00:00.000Z";
const source = "int main() {\n\n  return 0;\n}";
const first: ReviewItem = {
  submissionId: "current-attempt",
  constraint: { id: "C1", text: "Dùng hàm nhập số", deduction: 2 },
  version: 3,
  assigneeId: null,
  verdict: "violation",
  evidence: [{ line: 3, text: "  return 0;" }],
  method: "hard-rule",
  required: true,
};
const next: ReviewItem = {
  submissionId: first.submissionId,
  constraint: { id: "C2", text: "Tách hàm xử lý", deduction: 1 },
  version: 8,
  assigneeId: null,
  verdict: "unsure",
  evidence: [],
  method: "model-unavailable",
  reason: "model-timeout",
  required: true,
};
const optional: ReviewItem = {
  submissionId: "another-attempt",
  constraint: { id: "C3", text: "Giữ đoạn xử lý đơn giản", deduction: 1 },
  verdict: "pass",
  evidence: [],
  method: "model",
  required: false,
};
const reviewer = {
  id: "fixture-reviewer",
  role: "ta",
  username: "reviewer",
  displayName: "Người duyệt mẫu",
};

const restoreBrowserMethods: (() => void)[] = [];

function provideBrowserMethod(target: object, key: string, value: unknown) {
  if (Reflect.has(target, key)) return;
  Object.defineProperty(target, key, { configurable: true, value });
  restoreBrowserMethods.push(() => {
    Reflect.deleteProperty(target, key);
  });
}

beforeEach(() => {
  provideBrowserMethod(
    HTMLElement.prototype,
    "scrollIntoView",
    () => undefined,
  );
  provideBrowserMethod(
    HTMLDialogElement.prototype,
    "showModal",
    function (this: HTMLDialogElement) {
      this.open = true;
    },
  );
  provideBrowserMethod(
    HTMLDialogElement.prototype,
    "close",
    function (this: HTMLDialogElement) {
      this.open = false;
    },
  );
});

afterEach(() => {
  for (const restore of restoreBrowserMethods.splice(0)) restore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function problem(status: number, kind: string) {
  return Response.json(
    { status, type: `https://leetkob.example/problems/${kind}` },
    { status, headers: { "Content-Type": "application/problem+json" } },
  );
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function reviewServer(items: ReviewItem[] = [first, next, optional]) {
  const state = {
    items,
    publishedAt: null as string | null,
    readiness: {
      classId: "cpp/class",
      deadline: lab.deadline,
      publishedAt: null,
      countedPendingJudge: 0,
      pendingReviews: items.filter((item) => item.required && !item.review)
        .length,
      pendingRechecks: 0,
      canPublish: items.every(
        (item) => !item.required || item.review !== undefined,
      ),
    } satisfies PublicationReadiness,
  };
  const overrides = new Map<
    string,
    (input: RequestInit | undefined) => Response | Promise<Response>
  >();
  const fetch = vi.fn<typeof globalThis.fetch>((path, options) => {
    const handle = overrides.get(
      `${options?.method} ${typeof path === "string" ? path : ""}`,
    );
    if (handle) return Promise.resolve(handle(options));
    if (options?.method === "GET") {
      if (path === labPath)
        return Promise.resolve(
          Response.json({ ...lab, publishedAt: state.publishedAt }),
        );
      if (path === queuePath)
        return Promise.resolve(Response.json({ items: state.items }));
      if (path === `${labPath}/publication-readiness`) {
        return Promise.resolve(
          Response.json({ ...state.readiness, publishedAt: state.publishedAt }),
        );
      }
      if (path === "/classes/cpp%2Fclass/members") {
        return Promise.resolve(Response.json({ items: [], nextCursor: null }));
      }
      if (typeof path === "string" && path.startsWith(`${queuePath}/`)) {
        const id = decodeURIComponent(path.slice(queuePath.length + 1));
        const detail = state.items.filter((item) => item.submissionId === id);
        if (detail.length > 0)
          return Promise.resolve(Response.json({ source, items: detail }));
      }
    }
    return Promise.resolve(problem(404, "review-not-found"));
  });
  vi.stubGlobal("fetch", fetch);
  return {
    state,
    fetch,
    on(
      method: string,
      path: string,
      handle: (input: RequestInit | undefined) => Response | Promise<Response>,
    ) {
      overrides.set(`${method} ${path}`, handle);
    },
    replace(item: ReviewItem) {
      state.items = state.items.map((row) =>
        row.submissionId === item.submissionId &&
        row.constraint.id === item.constraint.id
          ? item
          : row,
      );
    },
  };
}

function reviewed(
  item: ReviewItem,
  verdict: "pass" | "violation",
  reason: string,
  evidence: ReviewItem["evidence"] = [],
): ReviewItem {
  return {
    ...item,
    review: { verdict, reason, evidence, reviewedBy: "fixture-ta" },
  };
}

function mutations(fetch: ReturnType<typeof reviewServer>["fetch"]) {
  return fetch.mock.calls
    .filter(
      ([, options]) => options?.method === "POST" || options?.method === "PUT",
    )
    .map(([path, options]) => {
      const body: unknown =
        typeof options?.body === "string"
          ? JSON.parse(options.body)
          : options?.body;
      return {
        path,
        method: options?.method,
        body,
        auth: new Headers(options?.headers).get("Authorization"),
      };
    });
}

function reviewPanel() {
  return within(screen.getByRole("region", { name: "Bài nộp" }));
}

it("validates an evidence-based decision and advances only after the server saves it", async () => {
  const server = reviewServer();
  const decisionPath = `${currentPath}/C1/decision`;
  const submitted = deferredResponse();
  server.on("PUT", decisionPath, () => submitted.promise);
  const user = userEvent.setup();
  render(<ReviewLab lab={lab} session={session} />);
  const row = await screen.findByRole("button", { name: /C1\s*Vi phạm/ });
  await user.click(row);
  const panel = reviewPanel();
  const heading = await panel.findByRole("heading", {
    name: first.constraint.text,
  });
  expect(heading).toHaveFocus();
  expect(row).toHaveAttribute("aria-pressed", "true");
  expect(
    panel.getByText(/Luật cứng: vi phạm. Bằng chứng ở dòng 3/),
  ).toBeVisible();
  expect(
    panel.getByRole("button", { name: "Dòng bằng chứng 2" }),
  ).toBeDisabled();
  const confirm = panel.getByRole("button", { name: "Xác nhận vi phạm" });
  await user.click(confirm);
  expect(panel.getByRole("alert")).toHaveTextContent(
    "Nhập lý do trước khi quyết định.",
  );
  await user.type(panel.getByLabelText("Lý do"), "  Bằng chứng ở dòng 1  ");
  const originalEvidence = panel.getByRole("button", {
    name: "Dòng bằng chứng 3",
  });
  expect(originalEvidence).toHaveAttribute("aria-pressed", "true");
  await user.click(originalEvidence);
  await user.click(confirm);
  expect(panel.getByRole("alert")).toHaveTextContent(
    "Bấm số dòng để chọn ít nhất một dòng bằng chứng.",
  );
  expect(mutations(server.fetch)).toEqual([]);

  await user.click(panel.getByRole("button", { name: "Dòng bằng chứng 1" }));
  expect(panel.getByText("Dòng bằng chứng đã chọn: 1")).toBeVisible();
  await user.click(panel.getByLabelText("Lưu rồi chuyển mục tiếp theo"));
  await user.click(confirm);
  expect(confirm).toBeDisabled();
  expect(panel.getByRole("button", { name: "Bác bỏ" })).toBeDisabled();
  expect(mutations(server.fetch)).toEqual([
    {
      path: decisionPath,
      method: "PUT",
      body: {
        decision: "confirm",
        lines: [1],
        reason: "Bằng chứng ở dòng 1",
        expectedVersion: 3,
      },
      auth: "Bearer ta:fixture-ta",
    },
  ]);
  const updated = reviewed(
    { ...first, version: 4 },
    "violation",
    "Bằng chứng ở dòng 1",
    [{ line: 1, text: "int main() {" }],
  );
  server.replace(updated);
  submitted.resolve(Response.json(updated));
  expect(
    await panel.findByRole("heading", { name: next.constraint.text }),
  ).toHaveFocus();
  expect(panel.getByText(/Mô hình trả lời quá thời gian/)).toBeVisible();
  expect(panel.getByLabelText("Lý do")).toHaveValue("");
  expect(
    screen.getByRole("button", { name: /C2\s*Không chắc/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await screen.findByRole("button", { name: /C1\s*Vi phạm.*Đã xác nhận/ }),
  ).toBeVisible();
});

it("refreshes a stale version and retries the same decision with the new version", async () => {
  const server = reviewServer([first]);
  const decisionPath = `${currentPath}/C1/decision`;
  let tried = false;
  server.on("PUT", decisionPath, () => {
    if (!tried) {
      tried = true;
      server.replace({ ...first, version: 4 });
      return problem(409, "stale-review");
    }
    const updated = reviewed(
      { ...first, version: 5 },
      "pass",
      "Không đủ bằng chứng",
    );
    server.replace(updated);
    return Response.json(updated);
  });
  render(
    <ReviewLab
      lab={lab}
      session={session}
      initialSelection={{
        submissionId: first.submissionId,
        constraintId: "C1",
      }}
    />,
  );
  const panel = reviewPanel();
  const reason = await panel.findByLabelText("Lý do");
  const user = userEvent.setup();
  await user.type(reason, "Không đủ bằng chứng");
  await user.click(panel.getByRole("button", { name: "Bác bỏ" }));
  expect(await panel.findByRole("alert")).toHaveTextContent(
    "Mục duyệt đã đổi.",
  );
  expect(reason).toHaveValue("Không đủ bằng chứng");
  await waitFor(() => {
    expect(
      server.fetch.mock.calls.filter(([path]) => path === currentPath),
    ).toHaveLength(2);
  });
  await user.click(panel.getByRole("button", { name: "Bác bỏ" }));
  expect(await panel.findByText("Đã bác bỏ")).toBeVisible();
  expect(mutations(server.fetch).map(({ body }) => body)).toEqual([
    { decision: "dismiss", reason: "Không đủ bằng chứng", expectedVersion: 3 },
    { decision: "dismiss", reason: "Không đủ bằng chứng", expectedVersion: 4 },
  ]);
});

it("pages class staff, excludes students from assignments, and keeps assignment versions current", async () => {
  const server = reviewServer([first]);
  server.on("GET", "/classes/cpp%2Fclass/members", () =>
    Response.json({
      items: [
        {
          id: "student-one",
          role: "student",
          username: "fixture-student",
          displayName: "Sinh viên mẫu",
        },
      ],
      nextCursor: "page/two",
    }),
  );
  server.on("GET", "/classes/cpp%2Fclass/members?cursor=page%2Ftwo", () =>
    Response.json({ items: [reviewer], nextCursor: null }),
  );
  let changes = 0;
  const assignPath = `${labPath}/review-assignments/current-attempt/C1`;
  server.on("PUT", assignPath, () => {
    changes++;
    if (changes === 1) return problem(404, "review-assignee-not-found");
    const assigneeId = changes === 2 ? reviewer.id : null;
    const version = changes + 2;
    server.replace({ ...first, version, assigneeId });
    return Response.json({
      submissionId: first.submissionId,
      constraintId: "C1",
      version,
      assigneeId,
    });
  });
  const user = userEvent.setup();
  render(
    <ReviewLab
      lab={lab}
      session={session}
      initialSelection={{ submissionId: first.submissionId }}
    />,
  );
  const control = await screen.findByRole("combobox", {
    name: "Trợ giảng phụ trách",
  });
  expect(
    within(control).queryByRole("option", { name: "Sinh viên mẫu" }),
  ).toBeNull();
  await user.selectOptions(control, reviewer.id);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Không tìm thấy trợ giảng",
  );
  expect(control).toHaveValue("");
  await user.selectOptions(control, reviewer.id);
  await waitFor(() => expect(control).toHaveValue(reviewer.id));
  expect(screen.queryByRole("alert")).toBeNull();
  await user.selectOptions(control, "");
  await waitFor(() => expect(control).toHaveValue(""));
  expect(mutations(server.fetch).map(({ body }) => body)).toEqual([
    { assigneeId: reviewer.id, expectedVersion: 3 },
    { assigneeId: reviewer.id, expectedVersion: 3 },
    { assigneeId: null, expectedVersion: 4 },
  ]);
});

it("opens a legacy receipt by its trimmed ID and keeps an unversioned decision on its original route", async () => {
  const server = reviewServer([]);
  const older: ReviewItem = { ...optional, submissionId: "older/1" };
  let entry = older;
  const path = `${queuePath}/older%2F1`;
  server.on("GET", path, () => Response.json({ source, items: [entry] }));
  server.on("PUT", `${path}/C3`, () => {
    entry = reviewed(older, "pass", "Mẫu cũ hợp lệ");
    return Response.json(entry);
  });

  render(<ReviewLab lab={lab} session={session} />);
  expect(
    await screen.findByText(/Chưa có bài được chấp nhận nào/),
  ).toBeVisible();
  const user = userEvent.setup();
  const input = screen.getByLabelText("Mở lần nộp cũ theo mã");
  const open = screen.getByRole("button", { name: "Mở bài nộp" });
  await user.type(input, "missing");
  await user.click(open);
  const panel = reviewPanel();
  expect(await panel.findByRole("alert")).toHaveTextContent(
    "Không tìm thấy bài nộp này trong lab",
  );
  await user.clear(input);
  await user.type(input, "  older/1  ");
  await user.click(open);
  expect(
    await screen.findByRole("heading", { name: /older\/1.*lần nộp cũ/ }),
  ).toBeVisible();
  expect(
    await panel.findByRole("heading", { name: older.constraint.text }),
  ).toBeVisible();
  expect(panel.queryByRole("alert")).toBeNull();
  expect(panel.queryByRole("combobox")).toBeNull();
  await user.type(panel.getByLabelText("Lý do"), "Mẫu cũ hợp lệ");
  await user.click(panel.getByRole("button", { name: "Bác bỏ" }));
  expect(await panel.findByText("Đã bác bỏ")).toBeVisible();
  expect(mutations(server.fetch)).toEqual([
    {
      path: `${path}/C3`,
      method: "PUT",
      body: { decision: "dismiss", reason: "Mẫu cũ hợp lệ" },
      auth: "Bearer ta:fixture-ta",
    },
  ]);
});

it("cancels the previous detail request when a source-only receipt is opened", async () => {
  const server = reviewServer([first]);
  let dismissedSignal: AbortSignal | null | undefined;
  server.on(
    "GET",
    currentPath,
    (options) =>
      new Promise<Response>((_resolve, reject) => {
        dismissedSignal = options?.signal;
        dismissedSignal?.addEventListener(
          "abort",
          () => reject(new DOMException("Selection changed", "AbortError")),
          { once: true },
        );
      }),
  );
  server.on("GET", `${queuePath}/source-only`, () =>
    Response.json({
      source: "// Bài cũ chưa có ràng buộc\nint main() {}",
      items: [],
    }),
  );

  const user = userEvent.setup();
  render(<ReviewLab lab={lab} session={session} />);
  await user.click(await screen.findByRole("button", { name: /C1\s*Vi phạm/ }));
  const panel = reviewPanel();
  expect(panel.getByText("Đang tải mã nguồn…")).toBeVisible();
  expect(dismissedSignal?.aborted).toBe(false);
  const input = screen.getByLabelText("Mở lần nộp cũ theo mã");
  const open = screen.getByRole("button", { name: "Mở bài nộp" });
  const reads = server.fetch.mock.calls.length;
  await user.type(input, "  ");
  await user.click(open);
  expect(server.fetch).toHaveBeenCalledTimes(reads);
  await user.type(input, "source-only");
  await user.click(open);
  expect(
    await panel.findByText("Bài này không có ràng buộc nào cần xét."),
  ).toBeVisible();
  expect(panel.getByText("// Bài cũ chưa có ràng buộc")).toBeVisible();
  expect(panel.queryByRole("alert")).toBeNull();
  expect(panel.queryByRole("button", { name: /Dòng bằng chứng/ })).toBeNull();
  expect(dismissedSignal?.aborted).toBe(true);
});

it("cancels and confirms Publish, then makes the reviewed evidence read-only", async () => {
  const saved = reviewed(first, "violation", "Đã kiểm tra", first.evidence);
  const server = reviewServer([saved]);
  const pending = deferredResponse();
  server.on("POST", `${labPath}/publish`, () => pending.promise);
  const user = userEvent.setup();
  render(
    <ReviewLab
      lab={lab}
      session={session}
      initialSelection={{ submissionId: first.submissionId }}
    />,
  );
  const panel = reviewPanel();
  expect(await panel.findByText("Đã xác nhận")).toBeVisible();
  const publish = screen.getByRole("button", { name: "Công bố điểm" });
  await waitFor(() => expect(publish).toBeEnabled());
  await user.click(publish);
  const dialog = within(
    screen.getByRole("dialog", { name: "Công bố điểm của lab này?" }),
  );
  await user.click(dialog.getByRole("button", { name: "Để sau" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(mutations(server.fetch)).toEqual([]);

  await user.click(publish);
  await user.click(dialog.getByRole("button", { name: "Công bố điểm" }));
  expect(dialog.getByRole("button", { name: "Đang công bố…" })).toBeDisabled();
  expect(dialog.getByRole("button", { name: "Để sau" })).toBeDisabled();
  server.state.publishedAt = publishedAt;
  pending.resolve(Response.json({ publishedAt, publishedBy: "fixture-ta" }));
  expect(await screen.findByText(/Đã công bố lúc/)).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(panel.getByLabelText("Lý do")).toHaveValue("Đã kiểm tra");
  expect(panel.getByLabelText("Lý do")).toBeDisabled();
  expect(
    panel.getByRole("button", { name: "Dòng bằng chứng 3" }),
  ).toBeDisabled();
  expect(panel.queryByRole("button", { name: "Xác nhận vi phạm" })).toBeNull();
  expect(screen.getByRole("link", { name: "Mở sổ điểm" })).toHaveAttribute(
    "href",
    "#/classes/cpp%2Fclass/gradebook",
  );
  expect(mutations(server.fetch)).toHaveLength(1);
});

it("refreshes readiness when the server blocks publishing after the dialog opens", async () => {
  const server = reviewServer([]);
  server.on("POST", `${labPath}/publish`, () => {
    server.state.readiness.canPublish = false;
    server.state.readiness.pendingReviews = 1;
    return Response.json(
      {
        type: "https://leetkob.example/problems/reviews-pending",
        status: 409,
        pendingReviewCount: 1,
      },
      { status: 409, headers: { "Content-Type": "application/problem+json" } },
    );
  });
  const user = userEvent.setup();
  render(<ReviewLab lab={lab} session={session} />);
  const publish = screen.getByRole("button", { name: "Công bố điểm" });
  await waitFor(() => expect(publish).toBeEnabled());
  await user.click(publish);
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Công bố điểm",
    }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Còn 1 mục");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await screen.findByText("1 mục còn chờ duyệt")).toBeVisible();
  expect(publish).toBeDisabled();
});

it("recovers the review queue after a transient request failure and stops polling when unmounted", async () => {
  vi.useFakeTimers();
  const server = reviewServer([first]);
  let attempts = 0;
  server.on("GET", queuePath, () =>
    attempts++ === 0
      ? problem(503, "internal-error")
      : Response.json({ items: [first] }),
  );
  const view = render(<ReviewLab lab={lab} session={session} />);
  expect(screen.getByText("Đang tải hàng đợi…")).toBeVisible();
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Máy chủ từ chối yêu cầu.",
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(screen.getByRole("button", { name: /C1\s*Vi phạm/ })).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  view.unmount();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(attempts).toBe(2);
});
