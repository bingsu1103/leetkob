import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CreateLabPage } from "../src/CreateLabPage.js";
import { LabTemplatesPage } from "../src/LabTemplatesPage.js";

const session = { role: "ta", token: "", label: "TA" } as const;
const course = { id: "math", termId: "t", status: "active", name: "Toán" };
const definition = {
  title: "Sum",
  statement: "Add",
  deadline: "2099-04-22T10:00:00.000Z",
  tests: [{ input: "3 5", expectedOutput: "8" }],
  constraints: [],
  outputComparison: "ignore-trailing-whitespace",
  topics: ["Math"],
  difficulty: "easy",
};
const draft = {
  id: "sum",
  classId: "math",
  definition,
  version: 4,
  openedLabId: null,
};
const template = { id: "tpl", classId: "math", title: "Sum", definition };

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

function respond(handler: (path: string, init: RequestInit) => Response) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) =>
    Promise.resolve(handler(path, init)),
  );
}

function bodyOf(init: RequestInit): unknown {
  return typeof init.body === "string" ? JSON.parse(init.body) : null;
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

it("saves edited tests and constraints before templating, then previews without rewriting the draft", async () => {
  const writes: unknown[] = [];
  const edited = {
    ...definition,
    statement: "## Example",
    deadline: new Date("2099-05-01T15:30").toISOString(),
    tests: [{ input: "12 6", expectedOutput: "18" }],
    constraints: [{ id: "loop", text: "Use a loop", deduction: 1.5 }],
    outputComparison: "exact",
  };
  respond((path, init) => {
    if (path === "/classes/math") return Response.json(course);
    if (init.method === "PATCH" || init.method === "POST")
      writes.push([path, bodyOf(init)]);
    if (path === "/lab-drafts/sum")
      return Response.json(
        init.method === "PATCH"
          ? { ...draft, definition: edited, version: 5 }
          : draft,
      );
    if (path === "/lab-templates")
      return Response.json({ ...template, definition: edited });
    if (path === "/lab-drafts/sum/student-preview")
      return Response.json({ ...edited, tests: undefined });
    return new Response(null, { status: 404 });
  });
  render(
    <CreateLabPage session={session} initialClassId="math" draftId="sum" />,
  );
  await screen.findByDisplayValue("Sum");
  change("Đề bài", "## Example");
  change("Hạn nộp", "2099-05-01T15:30");
  fireEvent.click(screen.getByLabelText("Chính xác từng ký tự"));
  fireEvent.click(screen.getByLabelText("Bỏ khoảng trắng cuối dòng"));
  expect(screen.getByLabelText("Chính xác từng ký tự")).not.toBeChecked();
  fireEvent.click(screen.getByLabelText("Chính xác từng ký tự"));
  click("Thêm test");
  change("Đầu vào 2", "12 6");
  change("Kết quả mong đợi 2", "18");
  expect(screen.getByLabelText("Đầu vào 1")).toHaveValue("3 5");
  click("Xóa test 1");
  expect(screen.getByRole("button", { name: "Xóa test 1" })).toBeDisabled();
  click("Thêm ràng buộc");
  change("Mã", "loop");
  change("Nội dung", "Use a loop");
  change("Điểm trừ", "");
  expect(screen.getByLabelText("Điểm trừ")).toHaveValue(null);
  change("Điểm trừ", "1.5");
  click("Thêm ràng buộc");
  click("Xóa ràng buộc C2");
  click("Lưu làm mẫu");
  expect(await screen.findByText("Đã lưu vào kho đề.")).toBeVisible();
  click("Xem như sinh viên");
  expect(await screen.findByRole("heading", { name: "Example" })).toBeVisible();
  expect(screen.getByText(/Use a loop · Trừ 1.5/)).toBeVisible();
  expect(writes).toEqual([
    ["/lab-drafts/sum", { expectedVersion: 4, definition: edited }],
    ["/lab-templates", { draftId: "sum" }],
  ]);
  click("Đóng bản xem trước");
  expect(screen.queryByRole("heading", { name: "Example" })).toBeNull();
});

function file(path: string, text: string) {
  return {
    webkitRelativePath: "Product/" + path,
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  };
}

it("keeps the draft on incomplete imports and preserves classification on a successful retry", async () => {
  const edits: unknown[] = [];
  respond((path, init) => {
    if (path === "/classes/math") return Response.json(course);
    if (init.method === "PATCH") {
      edits.push(bodyOf(init));
      return new Response(null, { status: 409 });
    }
    return Response.json(draft);
  });
  render(
    <CreateLabPage session={session} initialClassId="math" draftId="sum" />,
  );
  const input = await screen.findByLabelText("Chọn thư mục đề");
  const files = [
    file("statement.md", "Multiply"),
    file("constraints.json", "[]"),
    file("tests/1.in", "2 4"),
  ];
  fireEvent.change(input, { target: { files } });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Thiếu tệp tests/1.out",
  );
  expect(screen.getByLabelText("Tên lab")).toHaveValue("Sum");
  fireEvent.change(input, {
    target: { files: [...files, file("tests/1.out", "8")] },
  });
  expect(await screen.findByText(/Đã nhập 1 test/)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  click("Lưu bản nháp");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByLabelText("Tên lab")).toHaveValue("Product");
  expect(screen.getByRole("button", { name: "Lưu bản nháp" })).toBeEnabled();
  expect(edits).toEqual([
    {
      expectedVersion: 4,
      definition: {
        ...definition,
        title: "Product",
        statement: "Multiply",
        tests: [{ input: "2 4", expectedOutput: "8" }],
      },
    },
  ]);
});

it("recovers from template search and copy errors, then navigates to the destination class draft", async () => {
  const copies: unknown[] = [];
  respond((path, init) => {
    if (path === "/lab-templates?q=")
      return new Response(null, { status: 503 });
    if (path === "/lab-templates?q=Other")
      return Response.json({ items: [], nextCursor: null });
    if (path === "/lab-templates?q=Sum")
      return Response.json({ items: [template], nextCursor: null });
    if (path === "/classes/new-class/lab-drafts") {
      copies.push(bodyOf(init));
      return copies.length === 1
        ? new Response(null, { status: 503 })
        : Response.json({ ...draft, id: "copy", classId: "new-class" });
    }
    return new Response(null, { status: 404 });
  });
  render(<LabTemplatesPage classId="new-class" session={session} />);
  expect(await screen.findByRole("alert")).toBeVisible();
  change("Tìm mẫu theo tiêu đề", "Other");
  expect(await screen.findByText(/Chưa có mẫu phù hợp/)).toBeVisible();
  change("Tìm mẫu theo tiêu đề", "Sum");
  expect(await screen.findByRole("heading", { name: "Sum" })).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  click("Nhân bản vào lớp");
  expect(await screen.findByRole("alert")).toBeVisible();
  click("Nhân bản vào lớp");
  await waitFor(() =>
    expect(location.hash).toBe("#/classes/new-class/drafts/copy"),
  );
  expect(copies).toEqual([{ templateId: "tpl" }, { templateId: "tpl" }]);
});

it("disables edits for an opened draft and links to the existing lab", async () => {
  respond((path) =>
    Response.json(
      path === "/classes/math" ? course : { ...draft, openedLabId: "live" },
    ),
  );
  render(
    <CreateLabPage session={session} initialClassId="math" draftId="sum" />,
  );
  expect(
    await screen.findByRole("link", { name: "Mở lab đã giao" }),
  ).toHaveAttribute("href", "#/labs/live");
  expect(screen.getByLabelText("Tên lab")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Lưu bản nháp" })).toBeDisabled();
  expect(screen.queryByLabelText("Lời giải chuẩn C++17")).toBeNull();
});

it("retries preflight for the same draft version and excludes deleted samples", async () => {
  const keys: (string | null)[] = [];
  const payloads: unknown[] = [];
  respond((path, init) => {
    if (path === "/classes/math") return Response.json(course);
    if (path === "/lab-drafts/sum") return Response.json(draft);
    if (path === "/lab-drafts/sum/preflight-runs") {
      keys.push(new Headers(init.headers).get("Idempotency-Key"));
      payloads.push(bodyOf(init));
      return keys.length === 1
        ? new Response(null, { status: 503 })
        : Response.json({ id: "run", status: "queued" });
    }
    if (path.endsWith("/preflight-runs/run"))
      return Response.json({
        status: "completed",
        draftVersion: 4,
        stale: false,
        referenceVerdicts: { verdict: "AC", tests: [] },
        samples: [{ label: "Wrong", verdict: "WA", tests: [] }],
        warnings: [],
      });
    return new Response(null, { status: 404 });
  });
  render(
    <CreateLabPage session={session} initialClassId="math" draftId="sum" />,
  );
  await screen.findByLabelText("Lời giải chuẩn C++17");
  change("Lời giải chuẩn C++17", "synthetic reference");
  click("Thêm mẫu sai");
  change("Tên mẫu", "Wrong");
  change("Mã nguồn mẫu", "synthetic wrong");
  click("Thêm mẫu sai");
  const remove = screen.getAllByRole("button", { name: "Bỏ mẫu" });
  fireEvent.click(remove[1]!);
  click("Kiểm định");
  expect(await screen.findByRole("alert")).toBeVisible();
  click("Kiểm định");
  expect(await screen.findByText("Wrong · WA")).toBeVisible();
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  const expected = {
    draftVersion: 4,
    referenceSource: "synthetic reference",
    incorrectSamples: [{ label: "Wrong", source: "synthetic wrong" }],
  };
  expect(payloads).toEqual([expected, expected]);
});
