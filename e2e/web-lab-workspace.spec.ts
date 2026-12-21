import { expect, test, type Page } from "@playwright/test";

async function enter(page: Page, route: string, code: string) {
  await page.goto("/#/" + route);
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill(code);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("sidebar authoring, filtered discovery and student drafts work across reloads", async ({
  browser,
  baseURL,
}) => {
  const options = baseURL ? { baseURL } : {};
  const ta = await browser.newPage(options);
  const student = await browser.newPage(options);
  const title = "Tổng trong mảng";
  const example = "  1  3\n  7  9";
  const statement = [
    "# Dữ liệu",
    "- Đọc `n`",
    "- In tổng",
    "\x60\x60\x60",
    example,
    "\x60\x60\x60",
  ].join("\n");
  try {
    await enter(ta, "", "ta:demo-ta");
    await ta
      .getByRole("link", { name: "Tạo lab", exact: true })
      .first()
      .click();
    const choice = ta.getByRole("combobox", { name: "Lớp", exact: true });
    await expect(choice).toHaveValue("");
    await choice.selectOption("demo-class");
    await ta.getByLabel("Tên lab").fill(title);
    ta.once("dialog", (dialog) => void dialog.dismiss());
    await ta.getByRole("link", { name: "Lớp của tôi", exact: true }).click();
    await expect(ta).toHaveURL(/#\/new$/);
    await expect(ta.getByLabel("Tên lab")).toHaveValue(title);
    await ta.getByLabel("Đề bài", { exact: true }).fill(statement);
    await ta.getByLabel("Độ khó").selectOption("medium");
    await ta.getByLabel("Chủ đề").fill(" Mảng,  mảng , Cơ   bản ");
    await ta.getByLabel("Hạn nộp").fill("2099-09-01T12:45");
    await ta.getByRole("button", { name: "Lưu bản nháp" }).click();
    await expect(ta).toHaveURL(/\/drafts\//);
    await ta.reload();
    await expect(ta.getByLabel("Độ khó")).toHaveValue("medium");
    await expect(ta.getByLabel("Chủ đề")).toHaveValue(/Mảng,\s*Cơ bản/);
    await ta.getByRole("button", { name: "Xem như sinh viên" }).click();
    await expect(ta.locator(".problem-text pre code")).toHaveJSProperty(
      "textContent",
      example,
    );
    await ta.getByRole("button", { name: "Mở nhận bài" }).click();
    await expect(ta.getByRole("heading", { name: title })).toBeVisible();
    await enter(student, "classes/demo-class/labs", "student:demo-student");
    await student.getByLabel("Độ khó").selectOption("medium");
    await student.getByLabel("Chủ đề").selectOption("Mảng");
    await expect(
      student.getByRole("progressbar", { name: "Medium" }),
    ).toHaveAttribute("max", "1");
    await expect(
      student.getByRole("link", { name: "Echo an integer" }),
    ).toHaveCount(0);
    await student.getByRole("link", { name: title }).click();
    await expect(student.locator(".problem-text pre code")).toHaveJSProperty(
      "textContent",
      example,
    );
    await expect(student.getByRole("timer")).toContainText("Còn");
    const editor = student.getByLabel("Mã nguồn C++17");
    await editor.fill("int main() {}");
    await expect(student.getByText(/Đã lưu nháp/)).toBeVisible();
    await student.reload();
    await expect(editor).toHaveValue("int main() {}");
    await editor.fill("int main() { return 1; }");
    await student
      .getByRole("link", { name: "Lớp của tôi", exact: true })
      .click();
    await expect(editor).toHaveCount(0);
    await student.goBack();
    await expect(editor).toHaveValue("int main() { return 1; }");
    const url = student.url();
    await student.getByRole("button", { name: "Đăng xuất" }).click();
    await expect(
      student.getByRole("button", { name: "Dùng mã truy cập PA#3" }),
    ).toBeVisible();
    await enter(student, url.split("#/")[1] ?? "", "student:demo-student");
    await expect(editor).toHaveValue("");
  } finally {
    await ta.context().close();
    await student.context().close();
  }
});
