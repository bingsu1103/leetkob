import { expect, test } from "@playwright/test";

test("serves the sign-in form and health check from the same origin", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Đăng nhập" })).toBeVisible();

  const health = await page.request.get("/health");
  expect(health.ok()).toBe(true);
  expect(await health.json()).toEqual({ status: "ok" });
});
