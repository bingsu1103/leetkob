import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { SessionGate } from "../src/SessionGate.js";

const student = {
  id: "new-student",
  role: "student",
  displayName: "An Phòng Thử",
  expiresAt: "2099-01-01T16:00:00.000Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

it("restores the server session while opening a lab from a link", async () => {
  history.replaceState(null, "", "/#/labs/echo-demo");
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      Response.json(
        path === "/auth/session"
          ? student
          : {
              id: "echo-demo",
              title: "Bài Echo",
              constraints: [],
              deadline: "2099-02-01T00:00:00Z",
            },
      ),
    ),
  );

  render(
    <SessionGate>
      {(session, signOut) => (
        <main>
          <h1>{session.label}</h1>
          <p>{location.hash}</p>
          <button onClick={signOut}>Đăng xuất</button>
        </main>
      )}
    </SessionGate>,
  );

  expect(
    await screen.findByRole("heading", { name: "Sinh viên An Phòng Thử" }),
  ).toBeVisible();
  expect(screen.getByText("#/labs/echo-demo")).toBeVisible();
});

it("signs in after a 401 and resumes the original in-app link", async () => {
  history.replaceState(null, "", "/#/labs/echo-demo");
  const requests: [string, string | undefined][] = [];
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    requests.push([path, init.method]);
    if (path === "/auth/session")
      return Promise.resolve(new Response(null, { status: 401 }));
    if (path === "/auth/sessions")
      return Promise.resolve(Response.json(student, { status: 201 }));
    return Promise.resolve(
      Response.json({
        id: "echo-demo",
        title: "Bài Echo",
        constraints: [],
        deadline: "2099-02-01T00:00:00Z",
      }),
    );
  });

  render(
    <SessionGate>
      {(session, signOut) => (
        <main>
          <h1>{session.label}</h1>
          <p>{location.hash}</p>
          <button onClick={signOut}>Đăng xuất</button>
        </main>
      )}
    </SessionGate>,
  );
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Tên đăng nhập"), "student-one");
  await user.type(
    screen.getByLabelText("Mật khẩu"),
    "synthetic-test-passphrase",
  );
  await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

  expect(
    await screen.findByRole("heading", { name: "Sinh viên An Phòng Thử" }),
  ).toBeVisible();
  expect(screen.getByText("#/labs/echo-demo")).toBeVisible();
  expect(requests).toContainEqual(["/auth/sessions", "POST"]);
});
