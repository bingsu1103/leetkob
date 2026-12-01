import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { listMySubmissions } from "../src/api.js";
import { LoginPage } from "../src/LoginPage.js";
import { SessionGate } from "../src/SessionGate.js";

const profile = {
  id: "fixture-account",
  displayName: "An thử nghiệm",
  role: "student",
  expiresAt: "2099-01-01T08:00:00.000Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  history.replaceState(null, "", "/");
});

it("clears activation inputs and returns to account sign-in after a successful activation", async () => {
  const password = "synthetic-long-passphrase";
  const request = vi.fn<typeof globalThis.fetch>((path) =>
    Promise.resolve(
      path === "/auth/activate"
        ? new Response(null, { status: 204 })
        : new Response(null, { status: 404 }),
    ),
  );
  vi.stubGlobal("fetch", request);
  const onSignIn = vi.fn();
  render(<LoginPage onSignIn={onSignIn} />);

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Kích hoạt tài khoản" }));
  expect(screen.getByLabelText("Mật khẩu")).toHaveAttribute(
    "autocomplete",
    "new-password",
  );
  await user.type(
    screen.getByLabelText("Mã kích hoạt"),
    " fixture-activation ",
  );
  await user.type(screen.getByLabelText("Mật khẩu"), password);
  await user.click(screen.getByRole("button", { name: "Kích hoạt" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Tài khoản đã kích hoạt. Bạn có thể đăng nhập.",
  );
  expect(screen.getByLabelText("Tên đăng nhập")).toBeVisible();
  expect(screen.getByLabelText("Mật khẩu")).toHaveValue("");
  expect(screen.queryByLabelText("Mã kích hoạt")).toBeNull();
  expect(onSignIn).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/auth/activate",
    expect.objectContaining({
      body: JSON.stringify({ code: "fixture-activation", password }),
      method: "POST",
      headers: { "Content-Type": "application/json" },
    }),
  );
});

it("validates a legacy access code locally and uses a readable name for a signed code", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const onSignIn = vi.fn();
  render(<LoginPage onSignIn={onSignIn} />);
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Dùng mã truy cập PA#3" }),
  );
  const code = screen.getByLabelText("Mã truy cập");
  await user.type(code, "root:invalid");
  await user.click(screen.getByRole("button", { name: "Đăng nhập" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Mã truy cập có dạng");
  expect(onSignIn).not.toHaveBeenCalled();
  await user.clear(code);
  const signed = `ta:fixture-ta.${"a".repeat(43)}`;
  await user.type(code, signed);
  await user.click(screen.getByRole("button", { name: "Đăng nhập" }));
  expect(onSignIn).toHaveBeenCalledExactlyOnceWith({
    role: "ta",
    label: "Trợ giảng fixture-ta",
    token: signed,
  });
  expect(request).not.toHaveBeenCalled();
});

it("keeps a cookie session visible if sign-out fails and clears it after retry", async () => {
  let signOuts = 0;
  const request = vi.fn<typeof globalThis.fetch>((path, init) => {
    if (path === "/auth/session" && init?.method === "GET") {
      return Promise.resolve(Response.json(profile));
    }
    if (path === "/auth/session" && init?.method === "DELETE") {
      return Promise.resolve(
        new Response(null, { status: signOuts++ === 0 ? 503 : 204 }),
      );
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  vi.stubGlobal("fetch", request);
  history.replaceState(null, "", "/#/me/submissions");
  render(
    <SessionGate>
      {(session, signOut) => (
        <main>
          <h1>{session.label}</h1>
          <button onClick={signOut}>Đăng xuất</button>
        </main>
      )}
    </SessionGate>,
  );

  expect(
    await screen.findByRole("heading", { name: "Sinh viên An thử nghiệm" }),
  ).toBeVisible();
  expect(sessionStorage.getItem("leetkob:token")).toBeNull();
  const user = userEvent.setup();
  const signOut = screen.getByRole("button", { name: "Đăng xuất" });
  await user.click(signOut);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Máy chủ từ chối yêu cầu.",
  );
  expect(signOut).toBeVisible();
  await user.click(signOut);
  expect(await screen.findByLabelText("Tên đăng nhập")).toBeVisible();
  expect(location.hash).toBe("#/");
  expect(
    request.mock.calls.map(([path, init]) => [
      path,
      init?.method,
      init?.headers,
    ]),
  ).toEqual([
    ["/auth/session", "GET", {}],
    ["/auth/session", "DELETE", { "X-Leetkob-Account": "fixture-account" }],
    ["/auth/session", "DELETE", { "X-Leetkob-Account": "fixture-account" }],
  ]);
});

it("returns to sign-in when a protected cookie request reports expiry", async () => {
  vi.stubGlobal("fetch", (path: string) =>
    Promise.resolve(
      path === "/auth/session"
        ? Response.json(profile)
        : new Response(null, { status: 401 }),
    ),
  );
  render(
    <SessionGate>
      {(session) => (
        <button
          onClick={() => {
            void listMySubmissions(session.token).catch(() => undefined);
          }}
        >
          Tải bài nộp
        </button>
      )}
    </SessionGate>,
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Tải bài nộp" }),
  );
  expect(await screen.findByLabelText("Tên đăng nhập")).toBeVisible();
  expect(sessionStorage.getItem("leetkob:token")).toBeNull();
});

it("revalidates the displayed account on focus and clears a replaced cookie session", async () => {
  const request = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(profile))
    .mockRejectedValueOnce(new Error("Transient connection loss"))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);
  render(<SessionGate>{(session) => <h1>{session.label}</h1>}</SessionGate>);
  const heading = await screen.findByRole("heading", {
    name: "Sinh viên An thử nghiệm",
  });
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(heading).toBeVisible();
  fireEvent(window, new Event("focus"));
  expect(await screen.findByLabelText("Tên đăng nhập")).toBeVisible();
  expect(request).toHaveBeenLastCalledWith(
    "/auth/session",
    expect.objectContaining({
      headers: { "X-Leetkob-Account": profile.id },
    }),
  );
});

it("restores and clears a legacy access code without calling the cookie session endpoint", async () => {
  sessionStorage.setItem("leetkob:token", "ta:fixture-ta");
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  render(
    <SessionGate>
      {(session, signOut) => (
        <main>
          <h1>{session.label}</h1>
          <button onClick={signOut}>Đăng xuất</button>
        </main>
      )}
    </SessionGate>,
  );
  expect(
    screen.getByRole("heading", { name: "Trợ giảng fixture-ta" }),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
  expect(await screen.findByLabelText("Tên đăng nhập")).toBeVisible();
  expect(sessionStorage.getItem("leetkob:token")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
