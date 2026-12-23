import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import type { createHttpApi } from "../backend/src/bootstrap/http-api.factory.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

async function signIn(page: Page, code: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill(code);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("each role sees its own overview and an administrator confirms account changes", async ({
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "leetkob-roles-browser-"));
  const database = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(database);
  const queue = new SqliteSubmissionQueue(database);
  const built = (await import(
    pathToFileURL(resolve("dist/bootstrap/http-api.factory.js")).href
  )) as { createHttpApi: typeof createHttpApi };
  for (const [id, title] of [
    ["roles-first", "Bài thứ nhất"],
    ["roles-second", "Bài thứ hai"],
  ] as const)
    store.seedLab({
      id,
      classId: "roles-class",
      title,
      deadline: new Date("2099-01-01T00:00:00.000Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
  store.assignTaToClass("roles-ta", "roles-class");
  for (const student of ["roles-student", "roles-idle"])
    store.enrollStudent(student, "roles-class");
  queue.enqueue("roles-first", "roles-student", "key", "int main(){}", []);
  const app = await built.createHttpApi({
    store,
    queue,
    reviews: queue.reviews,
    staticRoot: resolve("dist/web"),
    classDatabasePath: database,
    identityDatabasePath: database,
  });
  await app.listen(0, "127.0.0.1");
  const baseURL = await app.getUrl();
  const student = await browser.newPage({ baseURL });
  const ta = await browser.newPage({ baseURL });
  const admin = await browser.newPage({ baseURL });
  try {
    await signIn(student, "student:roles-student");
    await expect(student.getByText("1/2 (50%)")).toBeVisible();
    await expect(student.getByText("0/2 (0%)")).toBeVisible();
    const claim = queue.claim(Date.now(), 60_000);
    if (!claim) throw new Error("Missing the synthetic submission");
    queue.complete(claim, { verdict: "AC", tests: [{ verdict: "AC" }] });
    // The accepted bar follows the verdict without a reload.
    await expect(
      student.getByRole("progressbar", { name: "Đạt AC" }),
    ).toHaveAttribute("value", "1", { timeout: 10_000 });
    await student.getByText("Chưa nộp (1)").click();
    await student.getByRole("link", { name: "Bài thứ hai, làm bài" }).click();
    await expect(
      student.getByRole("heading", { name: "Bài thứ hai" }),
    ).toBeVisible();

    await signIn(ta, "ta:roles-ta");
    const students = ta.getByRole("table", { name: "Tiến độ từng sinh viên" });
    await expect(
      students.getByRole("row", { name: /roles-student/ }),
    ).toContainText("50%");
    await expect(
      students.getByRole("row", { name: /roles-idle/ }),
    ).toContainText("0%");
    const second = ta
      .getByRole("table", { name: "Tiến độ từng lab" })
      .getByRole("row", { name: /Bài thứ hai/ });
    await second.getByText("2 sinh viên").click();
    await expect(second.getByText("roles-idle")).toBeVisible();

    await signIn(admin, "admin:roles-admin");
    await admin.getByRole("link", { name: "Quản lý tài khoản" }).click();
    await admin.getByLabel("Tên đăng nhập").fill("roles-member");
    await admin.getByLabel("Tên hiển thị").fill("Thành viên mẫu");
    await admin.getByRole("button", { name: "Tạo tài khoản" }).click();
    const role = admin.getByLabel("Vai trò của Thành viên mẫu");
    // People reach the menu by keyboard or mouse, which focuses it first.
    await role.focus();
    await role.selectOption("ta");
    const dialog = admin.getByRole("dialog", {
      name: "Đổi vai trò tài khoản?",
    });
    await expect(dialog).toContainText("Sinh viên → Trợ giảng");
    await admin.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(role).toHaveValue("student");
    await expect(role).toBeFocused();
    await role.selectOption("ta");
    await dialog.getByRole("button", { name: "Đổi vai trò" }).click();
    await expect(
      admin.getByText("Đã đổi vai trò của Thành viên mẫu thành Trợ giảng."),
    ).toBeVisible();
    await expect(role).toHaveValue("ta");
    await expect(role).toBeFocused();
  } finally {
    await student.context().close();
    await ta.context().close();
    await admin.context().close();
    await app.close();
    queue.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
