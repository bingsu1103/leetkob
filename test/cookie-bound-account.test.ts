import { expect, it } from "vitest";

import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import { buildApp } from "./helpers/app.js";

const testPassword = "synthetic-account-binding-passphrase";
const admin = { authorization: "Bearer admin:synthetic-admin" };

async function signInSyntheticStudent(
  app: ReturnType<typeof buildApp>,
  username: string,
) {
  const created = await app.inject({
    url: "/admin/accounts",
    method: "POST",
    headers: admin,
    payload: { username, displayName: username, role: "student" },
  });
  expect(created.statusCode).toBe(201);
  const { account, activationCode } = created.json<{
    account: { id: string };
    activationCode: string;
  }>();
  const activated = await app.inject({
    url: "/auth/activate",
    method: "POST",
    payload: { code: activationCode, password: testPassword },
  });
  expect(activated.statusCode).toBe(204);
  const signedIn = await app.inject({
    url: "/auth/sessions",
    method: "POST",
    payload: { username, password: testPassword },
  });
  expect(signedIn.statusCode).toBe(201);
  const cookie = signedIn.headers["set-cookie"]?.split(";", 1)[0];
  if (!cookie) throw new Error("Expected a synthetic session cookie");
  return { id: account.id, cookie };
}

it("rejects a cookie from a different signed-in account on an ordinary API read", async () => {
  const store = new InMemoryLabRepository([
    {
      id: "lab-b",
      classId: "class-b",
      title: "Synthetic B lab",
      deadline: new Date("2026-12-10T00:00:00.000Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    },
  ]);
  const app = buildApp({
    store,
    identityDatabasePath: ":memory:",
    now: () => new Date("2026-12-01T00:00:00.000Z"),
  });
  try {
    const first = await signInSyntheticStudent(app, "student-alpha");
    const second = await signInSyntheticStudent(app, "student-beta");
    store.enrollStudent(second.id, "class-b");

    const previousTab = await app.inject({
      url: "/labs/lab-b",
      headers: { cookie: second.cookie, "X-Leetkob-Account": first.id },
    });
    expect(previousTab.statusCode).toBe(401);
    expect(previousTab.headers["content-type"]).toContain(
      "application/problem+json",
    );
    expect(previousTab.json()).toMatchObject({
      status: 401,
      instance: "/labs/lab-b",
    });
    expect(previousTab.json<{ type: string }>().type).toMatch(
      /^https:\/\/leetkob\.example\/problems\//,
    );

    const currentTab = await app.inject({
      url: "/labs/lab-b",
      headers: { cookie: second.cookie, "X-Leetkob-Account": second.id },
    });
    expect(currentTab.statusCode).toBe(200);
    expect(currentTab.json()).toMatchObject({
      id: "lab-b",
      title: "Synthetic B lab",
    });
  } finally {
    await app.close();
  }
});
