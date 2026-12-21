import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/App.js";
import { CreateLabPage } from "../src/CreateLabPage.js";

const session = { role: "ta", token: "", label: "TA" } as const;
const course = { id: "c2", name: "Cơ sở", status: "active", termId: "t" };
const definition = {
  title: "Echo",
  statement: "Print",
  deadline: "2099-01-01T10:00:00.000Z",
  tests: [{ input: "", expectedOutput: "" }],
  constraints: [],
  outputComparison: "ignore-trailing-whitespace",
};
const draft = {
  id: "d",
  classId: "c2",
  version: 1,
  definition,
  openedLabId: null,
};

function respond(handler: (path: string, init: RequestInit) => Response) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) =>
    Promise.resolve(handler(path, init)),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
  sessionStorage.clear();
});

it("retries a failed page, excludes archived classes and previews through the chosen class draft", async () => {
  let failed = false;
  const writes: string[] = [];
  respond((path: string, init: RequestInit) => {
    if (init.method === "POST") writes.push(path);
    if (path === "/classes")
      return Response.json({
        items: [{ ...course, id: "c1", status: "archived" }],
        nextCursor: "page2",
      });
    if (path === "/classes?cursor=page2") {
      if (!failed) {
        failed = true;
        return new Response(null, { status: 500 });
      }
      return Response.json({ items: [course], nextCursor: null });
    }
    if (path === "/classes/c2/lab-drafts") return Response.json(draft);
    if (path === "/lab-drafts/d/student-preview")
      return Response.json(definition);
    return new Response(null, { status: 404 });
  });
  render(<CreateLabPage session={session} />);
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
  await screen.findByRole("option", { name: "Cơ sở (c2)" });
  expect(screen.queryByRole("option", { name: /c1/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Lớp"), { target: { value: "c2" } });
  fireEvent.click(screen.getByText("Chọn lớp khác"));
  fireEvent.change(screen.getByLabelText("Lớp"), { target: { value: "c2" } });
  fireEvent.change(screen.getByLabelText("Tên lab"), {
    target: { value: "Echo" },
  });
  const cancel = vi.fn(() => false);
  vi.stubGlobal("confirm", cancel);
  fireEvent.click(screen.getByText("Chọn lớp khác"));
  expect(cancel).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Tên lab")).toHaveValue("Echo");
  fireEvent.click(screen.getByText("Xem như sinh viên"));
  expect(await screen.findByText("Bản xem trước của sinh viên")).toBeVisible();
  expect(writes).toEqual(["/classes/c2/lab-drafts"]);
  expect(screen.getByLabelText("Lớp")).toHaveAttribute("readonly");
  expect(screen.queryByText("Chọn lớp khác")).toBeNull();
});

it("shows administrator guidance without assignments", async () => {
  respond(() => Response.json({ items: [], nextCursor: null }));
  render(<CreateLabPage session={session} />);
  expect(await screen.findByText(/quản trị viên/)).toBeVisible();
  expect(screen.queryByLabelText("Tên lab")).toBeNull();
});

it("never displays a draft under a different class", async () => {
  respond((path: string) =>
    Response.json(
      path === "/classes/c2" ? course : { ...draft, classId: "c3" },
    ),
  );
  render(<CreateLabPage session={session} initialClassId="c2" draftId="d" />);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByDisplayValue("Echo")).toBeNull();
});

it("blocks leaving a changed form by hash or reload, then permits navigation after saving", async () => {
  history.replaceState(null, "", "/#/new");
  history.pushState(null, "", "/#/classes/c2/new");
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  respond((path: string) => {
    if (path === "/auth/session")
      return Response.json({
        id: "ta",
        role: "ta",
        displayName: "TA",
        expiresAt: "2099-01-01T10:00:00Z",
      });
    if (path === "/classes/c2") return Response.json(course);
    if (path.endsWith("lab-drafts") || path.endsWith("/d"))
      return Response.json(draft);
    return Response.json({ items: [course], nextCursor: null, unreadCount: 0 });
  });
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Tên lab"), {
    target: { value: "Echo" },
  });
  expect(
    window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
  ).toBe(false);
  location.hash = "#/calendar";
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(location.hash).toBe("#/classes/c2/new"));
  history.back();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  expect(location.hash).toBe("#/classes/c2/new");
  expect(screen.getByLabelText("Tên lab")).toHaveValue("Echo");
  history.back();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(3));
  fireEvent.click(screen.getByText("Lưu bản nháp"));
  await waitFor(() => expect(location.hash).toBe("#/classes/c2/drafts/d"));
  await screen.findByDisplayValue("Echo");
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(
    window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
  ).toBe(true);
});

it("saves metadata-only edits once and retries opening the resulting version", async () => {
  const changes: unknown[] = [];
  const opens: unknown[] = [];
  respond((path, init) => {
    if (path === "/classes/c2") return Response.json(course);
    if (path === "/lab-drafts/d" && init.method === "PATCH") {
      changes.push(
        typeof init.body === "string" ? JSON.parse(init.body) : null,
      );
      return Response.json({
        ...draft,
        version: 2,
        definition: { ...definition, difficulty: "hard", topics: ["Graph"] },
      });
    }
    if (path === "/lab-drafts/d/open") {
      opens.push(typeof init.body === "string" ? JSON.parse(init.body) : null);
      return opens.length === 1
        ? new Response(null, { status: 500 })
        : Response.json({ id: "lab1" });
    }
    return Response.json(draft);
  });
  render(<CreateLabPage session={session} initialClassId="c2" draftId="d" />);
  fireEvent.change(await screen.findByLabelText("Độ khó"), {
    target: { value: "hard" },
  });
  fireEvent.change(screen.getByLabelText("Chủ đề"), {
    target: { value: " Graph,graph " },
  });
  fireEvent.click(screen.getByText("Mở nhận bài"));
  await screen.findByText(/cùng bản nháp/);
  fireEvent.click(screen.getByText("Mở nhận bài"));
  await waitFor(() => expect(location.hash).toBe("#/labs/lab1"));
  expect(changes).toEqual([
    {
      expectedVersion: 1,
      definition: { ...definition, difficulty: "hard", topics: ["Graph"] },
    },
  ]);
  expect(opens).toEqual([{ expectedVersion: 2 }, { expectedVersion: 2 }]);
});

it("keeps classification separate when importing a problem folder", async () => {
  respond(() => Response.json(course));
  render(<CreateLabPage session={session} initialClassId="c2" />);
  fireEvent.change(await screen.findByLabelText("Độ khó"), {
    target: { value: "hard" },
  });
  const topics = screen.getByLabelText("Chủ đề");
  fireEvent.change(topics, { target: { value: "Đồ thị,  đồ thị, BFS" } });
  fireEvent.blur(topics);
  const files = Object.entries({
    "statement.md": "# Duyệt",
    "constraints.json": "[]",
    "tests/1.in": "1",
    "tests/1.out": "2",
  }).map(([name, text]) => ({
    webkitRelativePath: "Graph/" + name,
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  }));
  fireEvent.change(screen.getByLabelText("Chọn thư mục đề"), {
    target: { files },
  });
  expect(await screen.findByDisplayValue("Graph")).toBeVisible();
  expect(screen.getByLabelText("Đề bài")).toHaveValue("# Duyệt");
  expect(screen.getByLabelText("Độ khó")).toHaveValue("hard");
  expect(topics).toHaveValue("Đồ thị,BFS");
});
