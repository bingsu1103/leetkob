import { expect, test } from "@playwright/test";

test("an administrator revokes a student's session in another browser context", async ({
  browser,
  baseURL,
}) => {
  const settings = baseURL ? { baseURL } : {};
  const admin = await browser.newPage(settings);
  const student = await browser.newPage(settings);
  try {
    const account = await admin.request.post("/admin/accounts", {
      headers: { authorization: "Bearer admin:demo-admin" },
      data: {
        username: "browser-student",
        displayName: "Sinh viên trình duyệt",
        role: "student",
      },
    });
    expect(account.status()).toBe(201);
    const { activationCode } = (await account.json()) as {
      activationCode: string;
    };
    const password = "synthetic-browser-passphrase";
    const activation = await student.request.post("/auth/activate", {
      data: { code: activationCode, password },
    });
    expect(activation.status()).toBe(204);

    await student.goto("/#/labs/demo-echo");
    await student.getByLabel("Tên đăng nhập").fill("browser-student");
    await student.getByLabel("Mật khẩu").fill(password);
    await student
      .getByRole("button", { name: "Đăng nhập", exact: true })
      .click();
    await expect(student).toHaveURL(/#\/labs\/demo-echo$/);
    await expect(
      student.getByText("Sinh viên Sinh viên trình duyệt"),
    ).toBeVisible();
    await student.reload();
    await expect(
      student.getByText("Sinh viên Sinh viên trình duyệt"),
    ).toBeVisible();

    await admin.goto("/#/admin/accounts");
    await admin.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
    await admin.getByLabel("Mã truy cập").fill("admin:demo-admin");
    await admin.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await admin
      .getByRole("listitem")
      .filter({
        has: admin.getByText("Sinh viên trình duyệt", { exact: true }),
      })
      .getByRole("button", { name: "Thu hồi phiên" })
      .click();
    await expect(
      admin.getByText("Đã thu hồi phiên của Sinh viên trình duyệt."),
    ).toBeVisible();

    await student.reload();
    await expect(student.getByLabel("Tên đăng nhập")).toBeVisible();
  } finally {
    await admin.context().close();
    await student.context().close();
  }
});
