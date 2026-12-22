import { describe, expect, it } from "vitest";

import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import { buildApp } from "./helpers/app.js";

const admin = { authorization: "Bearer admin:synthetic-admin" };
const password = "synthetic-test-passphrase";

function setup() {
  let now = new Date("2026-12-01T08:00:00.000Z");
  const app = buildApp({
    store: new InMemoryLabRepository(),
    identityDatabasePath: ":memory:",
    now: () => now,
  });
  return { app, setTime: (value: string) => (now = new Date(value)) };
}

async function createAccount(app: ReturnType<typeof buildApp>) {
  const response = await app.inject({
    url: "/admin/accounts",
    method: "POST",
    headers: admin,
    payload: {
      username: "student-one",
      displayName: "Sinh viên mẫu",
      role: "student",
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ account: { id: string }; activationCode: string }>();
}

async function activate(app: ReturnType<typeof buildApp>, code: string) {
  return app.inject({
    url: "/auth/activate",
    method: "POST",
    payload: { code, password },
  });
}

async function signIn(
  app: ReturnType<typeof buildApp>,
  username = "student-one",
  suppliedPassword = password,
) {
  return app.inject({
    url: "/auth/sessions",
    method: "POST",
    payload: { username, password: suppliedPassword },
  });
}

function cookieOf(header: string | undefined): string {
  return header?.split(";", 1)[0] ?? "";
}

describe("account and browser sessions", () => {
  it("limits sign-in per client address behind the loopback proxy", async () => {
    const { app } = setup();
    const attempt = (forwardedFor: string) =>
      app.inject({
        url: "/auth/sessions",
        method: "POST",
        headers: { "x-forwarded-for": forwardedFor },
        payload: {},
      });
    try {
      for (let count = 0; count < 20; count += 1)
        expect((await attempt("203.0.113.7")).statusCode).toBe(400);
      expect((await attempt("203.0.113.7")).statusCode).toBe(429);
      // The proxy appends the real address, so an invented prefix changes nothing.
      expect((await attempt("198.51.100.1, 203.0.113.7")).statusCode).toBe(429);
      expect((await attempt("203.0.113.8")).statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it("consumes activation once and expires the session at the exact deadline", async () => {
    const { app, setTime } = setup();
    try {
      const { activationCode } = await createAccount(app);
      expect((await activate(app, activationCode)).statusCode).toBe(204);
      expect((await activate(app, activationCode)).statusCode).toBe(401);

      const response = await signIn(app);
      expect(response.statusCode).toBe(201);
      expect(response.headers["set-cookie"]).toContain("HttpOnly");
      expect(response.headers["set-cookie"]).toContain("SameSite=Lax");
      const headers = { cookie: cookieOf(response.headers["set-cookie"]) };
      setTime("2026-12-01T15:59:59.000Z");
      const current = await app.inject({ url: "/auth/session", headers });
      expect(current.statusCode).toBe(200);
      expect(current.json()).toMatchObject({
        displayName: "Sinh viên mẫu",
        role: "student",
        expiresAt: "2026-12-01T16:00:00.000Z",
      });
      setTime("2026-12-01T16:00:00.000Z");
      expect(
        (await app.inject({ url: "/auth/session", headers })).statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("refuses account management to students and revokes browser sessions", async () => {
    const { app } = setup();
    try {
      const { account, activationCode } = await createAccount(app);
      await activate(app, activationCode);
      const first = await signIn(app);
      const headers = { cookie: cookieOf(first.headers["set-cookie"]) };
      expect(
        (await app.inject({ url: "/admin/accounts", headers })).statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            url: `/admin/accounts/${account.id}/revoke-sessions`,
            method: "POST",
            headers: admin,
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await app.inject({ url: "/auth/session", headers })).statusCode,
      ).toBe(401);

      const second = await signIn(app);
      const secondHeaders = { cookie: cookieOf(second.headers["set-cookie"]) };
      expect(
        (
          await app.inject({
            url: `/admin/accounts/${account.id}`,
            method: "PATCH",
            headers: admin,
            payload: { active: false },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await app.inject({ url: "/auth/session", headers: secondHeaders }))
          .statusCode,
      ).toBe(401);
      expect((await signIn(app)).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("gives unknown accounts and incorrect passwords the same failure", async () => {
    const { app } = setup();
    try {
      const { activationCode } = await createAccount(app);
      await activate(app, activationCode);
      const unknown = await signIn(app, "unknown-person");
      const incorrect = await signIn(
        app,
        "student-one",
        "synthetic-other-passphrase",
      );
      expect(unknown.statusCode).toBe(401);
      expect(incorrect.json()).toEqual(unknown.json());
    } finally {
      await app.close();
    }
  });

  it("requires the application origin to end a cookie session", async () => {
    const { app } = setup();
    try {
      const { activationCode } = await createAccount(app);
      await activate(app, activationCode);
      const signedIn = await signIn(app);
      const headers = { cookie: cookieOf(signedIn.headers["set-cookie"]) };
      expect(
        (
          await app.inject({
            url: "/auth/session",
            method: "DELETE",
            headers: { ...headers, origin: "https://example.invalid" },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            url: "/auth/session",
            method: "DELETE",
            headers,
            sameOrigin: true,
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await app.inject({ url: "/auth/session", headers })).statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });
});
