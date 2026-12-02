import { expect, test, type Page } from "@playwright/test";

const administrator = { authorization: "Bearer admin:demo-admin" };
const password = "synthetic-classroom-passphrase";

async function provision(
  page: Page,
  username: string,
  displayName: string,
  role: string,
) {
  const response = await page.request.post("/admin/accounts", {
    headers: administrator,
    data: { username, displayName, role },
  });
  expect(response.status()).toBe(201);
  const { activationCode } = (await response.json()) as {
    activationCode: string;
  };
  expect(
    (
      await page.request.post("/auth/activate", {
        data: { code: activationCode, password },
      })
    ).status(),
  ).toBe(204);
}

async function login(page: Page, username: string) {
  await page.goto("/");
  await page.getByLabel("Tên đăng nhập").fill(username);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("an administrator creates a class, the TA imports a roster, and the student sees it", async ({
  browser,
  baseURL,
  page,
}) => {
  const options = baseURL ? { baseURL } : {};
  const ta = await browser.newPage(options);
  const student = await browser.newPage(options);
  try {
    await provision(page, "classroom-ta", "Trợ giảng mẫu", "ta");
    await provision(page, "classroom-sv", "Sinh viên mẫu", "student");

    await page.goto("/#/admin/classes");
    await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
    await page.getByLabel("Mã truy cập").fill("admin:demo-admin");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await page.getByLabel("Tên học kỳ").fill("Học kỳ thử");
    await page.getByRole("button", { name: "Tạo học kỳ" }).click();
    await page.getByLabel("Tên lớp").fill("C++ lớp thử");
    await page.getByRole("button", { name: "Tạo lớp" }).click();
    await page.getByRole("link", { name: "C++ lớp thử" }).click();
    await page
      .getByLabel("Gán trợ giảng")
      .selectOption({ label: "Trợ giảng mẫu" });
    await page.getByRole("button", { name: "Gán trợ giảng" }).click();
    await expect(page.getByText("Đã gán trợ giảng.")).toBeVisible();

    await login(ta, "classroom-ta");
    await ta.getByRole("link", { name: "C++ lớp thử" }).click();
    await ta.getByLabel("CSV có cột username").fill("username\nclassroom-sv");
    await ta.getByRole("button", { name: "Xem trước" }).click();
    await expect(ta.getByText("Sẵn sàng")).toBeVisible();
    await ta.getByRole("button", { name: "Xác nhận thêm" }).click();
    await expect(
      ta.getByText("Đã thêm 1 sinh viên. Bỏ qua 0 dòng."),
    ).toBeVisible();

    await login(student, "classroom-sv");
    const classLink = student.getByRole("link", { name: "C++ lớp thử" });
    await expect(classLink).toBeVisible();
    for (const width of [375, 768, 1440]) {
      await student.setViewportSize({ width, height: 900 });
      await expect(classLink).toBeVisible();
      expect(
        await student.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await classLink.click();
    await expect(
      student.getByRole("heading", { name: "C++ lớp thử" }),
    ).toBeVisible();
    await expect(
      student.getByRole("heading", { name: "Thành viên" }),
    ).toHaveCount(0);
  } finally {
    await ta.context().close();
    await student.context().close();
  }
});
