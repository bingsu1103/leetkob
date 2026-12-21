import { expect, test } from "@playwright/test";

test("student navigates from a missing page to a responsive private activity calendar", async ({
  page,
}) => {
  await page.goto("/#/missing");
  await page.getByRole("button", { name: "Hiện mật khẩu" }).click();
  await expect(page.getByLabel("Mật khẩu")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill("student:demo-student");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("heading", { name: /404/ })).toBeVisible();
  const account = page.getByRole("button", { name: /Sinh viên demo-student/ });
  await account.press("Enter");
  const profile = page.getByRole("link", { name: "Hồ sơ của tôi" });
  await profile.press("Escape");
  await expect(account).toBeFocused();
  await account.click();
  await profile.click();
  await expect(page).toHaveURL(/#\/profile$/);
  await expect(
    page.getByRole("heading", { name: "Hồ sơ của tôi" }),
  ).toBeVisible();
  await page.getByLabel("Khoảng thời gian").selectOption("12");
  await expect(page.getByText("Chuỗi hiện tại")).toBeVisible();
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 840 });
    await expect(
      page.getByRole("heading", { name: "Hoạt động nộp bài" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await account.click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
  await expect(page.getByText("Chuỗi hiện tại")).toHaveCount(0);
});
