import { expect, test, type Page } from "@playwright/test";

async function legacySignIn(page: Page, url: string, access: string) {
  await page.goto(url);
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill(access);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("a saved draft is visible only to staff until submissions open", async ({
  browser,
  baseURL,
}) => {
  const options = baseURL ? { baseURL } : {};
  const ta = await browser.newPage(options);
  const student = await browser.newPage(options);
  try {
    await legacySignIn(ta, "/#/classes/demo-class/new", "ta:demo-ta");
    await ta.getByLabel("Tên lab").fill("Echo từ bản nháp");
    await ta
      .getByLabel("Đề bài", { exact: true })
      .fill("In lại số nguyên đầu vào.");
    await ta.getByLabel("Hạn nộp").fill("2099-01-01T17:00");
    await ta.getByRole("button", { name: "Lưu bản nháp" }).click();
    await expect(ta).toHaveURL(/\/drafts\//);
    await ta.reload();
    await expect(ta.getByLabel("Tên lab")).toHaveValue("Echo từ bản nháp");
    await ta
      .getByLabel("Lời giải chuẩn C++17")
      .fill("int main() { return 0; }");
    await ta.getByRole("button", { name: "Thêm mẫu sai" }).click();
    await ta.getByLabel("Tên mẫu").fill("Bỏ qua dữ liệu");
    await ta.getByLabel("Mã nguồn mẫu").fill("int main() { return 0; }");
    await ta.getByRole("button", { name: "Kiểm định", exact: true }).click();
    const weakTests = ta.getByText("Mẫu sai “Bỏ qua dữ liệu” qua tất cả test.");
    await expect(weakTests).toBeVisible();
    const patches: string[] = [];
    ta.on("request", (request) => {
      if (
        request.method() === "PATCH" &&
        request.url().includes("/lab-drafts/")
      )
        patches.push(request.url());
    });
    await ta.getByRole("button", { name: "Xem như sinh viên" }).click();
    await expect(
      ta.getByRole("heading", { name: "Bản xem trước của sinh viên" }),
    ).toBeVisible();
    await expect(weakTests).toBeVisible();
    expect(patches).toEqual([]);

    await legacySignIn(
      student,
      "/#/classes/demo-class/labs",
      "student:demo-student",
    );
    await expect(
      student.getByRole("link", { name: "Echo an integer" }),
    ).toBeVisible();
    await expect(
      student.getByRole("link", { name: "Echo từ bản nháp" }),
    ).toHaveCount(0);

    await ta.route(
      "**/lab-drafts/*/open",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    const open = ta.getByRole("button", { name: "Mở nhận bài" });
    await open.click();
    await expect(
      ta.getByRole("alert").filter({
        hasText:
          "Chưa nhận được xác nhận mở lab. Bấm Mở nhận bài để thử lại trên cùng bản nháp.",
      }),
    ).toBeVisible();
    await open.click();
    await expect(
      ta.getByRole("heading", { name: "Echo từ bản nháp" }),
    ).toBeVisible();
    expect(patches).toEqual([]);
    await student.reload();
    await expect(
      student.getByRole("link", { name: "Echo từ bản nháp" }),
    ).toBeVisible();
  } finally {
    await ta.context().close();
    await student.context().close();
  }
});
