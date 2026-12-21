import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ClassLabsPage } from "../src/ClassLabsPage.js";
const session = {
  role: "student",
  token: "student:demo",
  label: "Demo",
} as const;
afterEach(() => vi.unstubAllGlobals());
it("combines all filters and keeps server totals independent of the current page", async () => {
  const requests: URLSearchParams[] = [];
  vi.stubGlobal("fetch", (path: string) => {
    if (path === "/classes/c")
      return Promise.resolve(Response.json({ name: "C", status: "active" }));
    const query = new URL(path, "https://example.org").searchParams;
    requests.push(query);
    return Promise.resolve(
      Response.json({
        items: query.has("cursor")
          ? []
          : [
              {
                id: "1",
                title: "Echo",
                status: "open",
                deadline: "2099-10-01T00:00:00Z",
                topics: ["Mảng"],
                difficulty: "easy",
              },
            ],
        nextCursor: query.has("cursor") ? null : "after",
        availableTopics: query.has("cursor") ? [] : ["Mảng"],
        progress: {
          easy: { ac: 3, total: 28 },
          medium: { ac: 0, total: 1 },
          hard: { ac: 1, total: 1 },
          unclassified: { ac: 0, total: 0 },
        },
      }),
    );
  });
  const user = userEvent.setup();
  render(<ClassLabsPage classId="c" session={session} />);
  expect(await screen.findByText("3/28")).toBeVisible();
  await user.type(screen.getByLabelText("Tìm theo tiêu đề"), "Echo");
  await user.click(screen.getByRole("button", { name: "Tìm" }));
  await user.selectOptions(screen.getByLabelText("Độ khó"), "easy");
  await user.selectOptions(screen.getByLabelText("Chủ đề"), "Mảng");
  await user.selectOptions(screen.getByLabelText("Trạng thái"), "open");
  await user.type(screen.getByLabelText("Hạn trước"), "2099-10-02");
  await user.click(await screen.findByRole("button", { name: "Trang tiếp" }));
  expect(await screen.findByText("Chưa có lab phù hợp.")).toBeVisible();
  expect(screen.getByLabelText("Chủ đề")).toHaveValue("Mảng");
  expect(screen.getByText("3/28")).toBeVisible();
  expect(Object.fromEntries(requests.at(-1) ?? [])).toEqual({
    q: "Echo",
    difficulty: "easy",
    topic: "Mảng",
    status: "open",
    dueBefore: new Date("2099-10-02T23:59:59.999").toISOString(),
    cursor: "after",
  });
  await user.selectOptions(screen.getByLabelText("Độ khó"), "unclassified");
  await waitFor(() =>
    expect(requests.at(-1)?.get("difficulty")).toBe("unclassified"),
  );
  expect(requests.at(-1)?.has("cursor")).toBe(false);
  await user.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(requests.at(-1)?.toString()).toBe("");
});
