import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { ClassDetailPage } from "../src/ClassDetailPage.js";
import type { Account, ClassMember } from "../src/api.js";

const classroom = {
  id: "class-fixture",
  termId: "term-fixture",
  name: "Lớp thử",
  status: "active",
};
const roster = "/classes/class-fixture/members";
const firstMembers: ClassMember[] = Array.from({ length: 25 }, (_, index) => ({
  id: `student-${index + 1}`,
  username: `fixture-student-${index + 1}`,
  displayName: `Sinh viên ${index + 1}`,
  role: "student",
}));
const assigned: ClassMember = {
  id: "ta-assigned",
  username: "fixture-assigned",
  displayName: "Trợ giảng đã gán",
  role: "ta",
};

afterEach(() => vi.unstubAllGlobals());

it("uses the roster cursor to show the next page and returns to the first page", async () => {
  const request = vi.fn<typeof globalThis.fetch>((path) => {
    if (path === "/classes/class-fixture")
      return Promise.resolve(Response.json(classroom));
    if (path === roster) {
      return Promise.resolve(
        Response.json({ items: firstMembers, nextCursor: "roster/page-2" }),
      );
    }
    if (path === `${roster}?cursor=roster%2Fpage-2`) {
      return Promise.resolve(
        Response.json({ items: [assigned], nextCursor: null }),
      );
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  vi.stubGlobal("fetch", request);
  render(
    <ClassDetailPage
      id={classroom.id}
      session={{ token: "ta:fixture-ta", role: "ta", label: "Trợ giảng" }}
    />,
  );
  const user = userEvent.setup();
  expect(await screen.findByText("Sinh viên 25")).toBeVisible();
  const firstTable = screen.getByRole("table");
  expect(within(firstTable).getAllByRole("row")).toHaveLength(26);
  await user.click(screen.getByRole("button", { name: "Trang tiếp theo" }));
  expect(await screen.findByText("Trợ giảng đã gán")).toBeVisible();
  expect(screen.queryByText("Sinh viên 25")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Trang trước" }));
  expect(await screen.findByText("Sinh viên 25")).toBeVisible();
  expect(screen.queryByText("Trợ giảng đã gán")).toBeNull();
  expect(
    request.mock.calls
      .map(([path]) => path)
      .filter(
        (path) =>
          path === roster || path === `${roster}?cursor=roster%2Fpage-2`,
      ),
  ).toEqual([roster, `${roster}?cursor=roster%2Fpage-2`, roster]);
});

it("shows the roster while scanning TA accounts and excludes TAs assigned on another roster page", async () => {
  let finishAccounts!: (response: Response) => void;
  const accountPage = new Promise<Response>((resolve) => {
    finishAccounts = resolve;
  });
  const eligible: Account = {
    id: "ta-eligible",
    username: "fixture-eligible",
    displayName: "Trợ giảng có thể gán",
    role: "ta",
    active: true,
    activated: true,
  };
  const result = {
    items: [
      eligible,
      { ...eligible, id: assigned.id, displayName: assigned.displayName },
    ],
    nextCursor: null,
  };
  let assignedEligible = false;
  const assignPath = "/admin/classes/class-fixture/ta/ta-eligible";
  const request = vi.fn<typeof globalThis.fetch>((path, options) => {
    if (path === "/classes/class-fixture")
      return Promise.resolve(Response.json(classroom));
    if (path === roster) {
      return Promise.resolve(
        Response.json({ items: firstMembers, nextCursor: "roster/page-2" }),
      );
    }
    if (path === `${roster}?cursor=roster%2Fpage-2`) {
      return Promise.resolve(
        Response.json({
          items: assignedEligible
            ? [assigned, { ...eligible, role: "ta" }]
            : [assigned],
          nextCursor: null,
        }),
      );
    }
    if (path === "/admin/accounts") {
      return Promise.resolve(
        Response.json({
          items: [
            {
              ...eligible,
              id: "ta-inactive",
              displayName: "Trợ giảng đã tắt",
              active: false,
            },
          ],
          nextCursor: "account/page-2",
        }),
      );
    }
    if (path === "/admin/accounts?cursor=account%2Fpage-2") {
      return assignedEligible
        ? Promise.resolve(Response.json(result))
        : accountPage;
    }
    if (path === assignPath && options?.method === "PUT") {
      assignedEligible = true;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  vi.stubGlobal("fetch", request);
  render(
    <ClassDetailPage
      id={classroom.id}
      session={{
        token: "admin:fixture-admin",
        role: "admin",
        label: "Quản trị",
      }}
    />,
  );
  expect(await screen.findByText("Sinh viên 25")).toBeVisible();
  const candidates = screen.getByRole("combobox", { name: "Gán trợ giảng" });
  expect(
    within(candidates).queryByRole("option", { name: eligible.displayName }),
  ).toBeNull();
  finishAccounts(Response.json(result));
  expect(
    await within(candidates).findByRole("option", {
      name: eligible.displayName,
    }),
  ).toBeVisible();
  expect(
    within(candidates).queryByRole("option", { name: assigned.displayName }),
  ).toBeNull();
  expect(
    within(candidates).queryByRole("option", { name: "Trợ giảng đã tắt" }),
  ).toBeNull();
  expect(screen.queryByText(assigned.displayName)).toBeNull();
  const user = userEvent.setup();
  await user.selectOptions(candidates, eligible.id);
  await user.click(screen.getByRole("button", { name: "Gán trợ giảng" }));
  expect(await screen.findByText("Đã gán trợ giảng.")).toBeVisible();
  await waitFor(() => expect(candidates).toBeEnabled());
  expect(
    within(candidates).queryByRole("option", { name: eligible.displayName }),
  ).toBeNull();
  expect(request).toHaveBeenCalledWith(
    assignPath,
    expect.objectContaining({ method: "PUT" }),
  );
});
