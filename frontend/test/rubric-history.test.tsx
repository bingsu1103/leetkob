import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { LabRubricHistory } from "../src/LabRubricHistory.js";
import type { RubricRevision } from "../src/api.js";

const ta = { token: "ta:t-a", role: "ta", label: "Trợ giảng" } as const;
const student = {
  token: "student:s-a",
  role: "student",
  label: "Sinh viên",
} as const;
const initial: RubricRevision = {
  labId: "lab-a",
  version: 1,
  changedAt: null,
  reason: null,
  constraints: [{ id: "rule-a", text: "Dùng đúng thuật toán", deduction: 3 }],
};
const current: RubricRevision = {
  ...initial,
  version: 2,
  changedAt: "2026-12-01T12:00:00.000Z",
  reason: "Trợ giảng khác cập nhật",
  constraints: [{ id: "rule-a", text: "Dùng đúng thuật toán", deduction: 2.5 }],
};

afterEach(() => vi.unstubAllGlobals());

it("refreshes after a stale rubric conflict while retaining the reason and proposed change", async () => {
  const attempts: unknown[] = [];
  const refresh = vi.fn();
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path.endsWith("/rubric-revisions"))
      return Promise.resolve(
        Response.json({
          items: attempts.length ? [initial, current] : [initial],
        }),
      );
    if (init.method !== "PATCH") throw new Error("Unexpected request");
    if (typeof init.body !== "string")
      throw new Error("Expected a rubric revision payload");
    attempts.push(JSON.parse(init.body) as unknown);
    if (attempts.length === 1)
      return Promise.resolve(
        Response.json(
          { type: "https://leetkob.example/problems/rubric-version-conflict" },
          {
            status: 409,
            headers: { "content-type": "application/problem+json" },
          },
        ),
      );
    return Promise.resolve(
      Response.json({
        ...current,
        version: 3,
        reason: "Điều chỉnh theo mô tả.",
        constraints: [
          {
            id: "rule-a",
            text: "Dùng đúng thuật toán",
            deduction: 2,
            clarification: "Áp dụng cho vòng lặp.",
          },
        ],
      }),
    );
  });
  const user = userEvent.setup();
  render(
    <LabRubricHistory
      labId="lab-a"
      session={ta}
      published={false}
      onChange={refresh}
    />,
  );
  await user.click(screen.getByText("Lịch sử ràng buộc"));
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Ràng buộc cần sửa" }),
    "rule-a",
  );
  const amount = screen.getByRole("spinbutton", { name: "Mức trừ mới" });
  const note = screen.getByRole("textbox", { name: "Lời giải thích bổ sung" });
  const reason = screen.getByRole("textbox", { name: "Lý do cập nhật" });
  await user.type(amount, "2");
  await user.type(note, "Áp dụng cho vòng lặp.");
  await user.type(reason, "Điều chỉnh theo mô tả.");
  await user.click(screen.getByRole("button", { name: "Lưu phiên bản" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/phiên bản mới/);
  expect(
    await screen.findByRole("heading", { name: /^Phiên bản 2/ }),
  ).toBeVisible();
  expect(amount).toHaveValue(2);
  expect(note).toHaveValue("Áp dụng cho vòng lặp.");
  expect(reason).toHaveValue("Điều chỉnh theo mô tả.");
  await user.click(screen.getByRole("button", { name: "Lưu phiên bản" }));
  expect(
    await screen.findByRole("heading", { name: /^Phiên bản 3/ }),
  ).toBeVisible();
  expect(attempts).toEqual(
    [1, 2].map((expectedVersion) => ({
      expectedVersion,
      reason: "Điều chỉnh theo mô tả.",
      changes: [
        {
          constraintId: "rule-a",
          deduction: 2,
          clarification: "Áp dụng cho vòng lặp.",
        },
      ],
    })),
  );
  expect(refresh).toHaveBeenCalledTimes(1);
});

it.each([
  [student, false],
  [ta, true],
] as const)(
  "keeps rubric history read-only for %o when published=%s",
  async (session, published) => {
    const paths: string[] = [];
    vi.stubGlobal("fetch", (path: string) => {
      paths.push(path);
      const version = {
        ...current,
        constraints: [
          {
            ...current.constraints[0],
            id: "rule-a",
            text: "Dùng đúng thuật toán",
            deduction: 2.5,
            clarification: "Giải thích công khai.",
          },
        ],
      };
      return Promise.resolve(Response.json({ items: [initial, version] }));
    });
    const user = userEvent.setup();
    render(
      <LabRubricHistory
        labId="lab-a"
        session={session}
        published={published}
      />,
    );
    expect(paths).toEqual([]);
    await user.click(screen.getByText("Lịch sử ràng buộc"));
    expect(await screen.findByText("Giải thích công khai.")).toBeVisible();
    expect(screen.getByText("Trợ giảng khác cập nhật")).toBeVisible();
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent?.slice(0, 12)),
    ).toEqual(["Phiên bản 2 ", "Phiên bản 1"]);
    expect(
      screen.queryByRole("combobox", { name: "Ràng buộc cần sửa" }),
    ).not.toBeInTheDocument();
    expect(paths).toEqual(["/labs/lab-a/rubric-revisions"]);
  },
);
