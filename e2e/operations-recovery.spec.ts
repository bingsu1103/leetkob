import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, code: string) {
  await page.goto("/#/ops/recovery");
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill(code);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("shows local restore evidence to an administrator and denies a student", async ({
  browser,
  baseURL,
}) => {
  const options = baseURL ? { baseURL } : {};
  const admin = await browser.newPage(options);
  const student = await browser.newPage(options);
  try {
    await signIn(admin, "admin:demo-admin");
    await expect(admin.getByText("Đã xác minh phục hồi")).toBeVisible();
    await expect(
      admin.getByRole("heading", { name: "Số bản ghi kiểm tra" }),
    ).toBeVisible();
    await signIn(student, "student:demo-student");
    await expect(student.getByRole("alert")).toHaveText(
      "Bạn không có quyền xem dữ liệu vận hành.",
    );
    const report = await student.request.get("/ops/reports/recovery", {
      headers: { authorization: "Bearer student:demo-student" },
    });
    expect(report.status()).toBe(403);
    expect(await report.text()).not.toContain("sampleChecks");
  } finally {
    await Promise.all([admin.context().close(), student.context().close()]);
  }
});
