import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import type { createHttpApi } from "../backend/src/bootstrap/http-api.factory.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

async function signIn(page: Page, path: string, code: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill(code);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("a TA publishes, reviews an appeal, and the student receives the updated grade", async ({
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "leetkob-appeal-browser-"));
  const database = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(database);
  const queue = new SqliteSubmissionQueue(database);
  const built = (await import(
    pathToFileURL(resolve("dist/bootstrap/http-api.factory.js")).href
  )) as { createHttpApi: typeof createHttpApi };
  let now = new Date("2099-01-01T00:00:00.000Z");
  const deadline = new Date("2099-01-02T00:00:00.000Z");
  const source = "int main() { return 0; }";
  const lab = "appeal-lab-browser";
  const group = "appeal-class-browser";
  store.seedLab({
    id: lab,
    classId: group,
    title: "Lab có khiếu nại",
    statement: "Viết một chương trình C++.",
    deadline,
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
    tests: [{ input: "", expectedOutput: "" }],
    constraints: [{ id: "C1", text: "Ràng buộc thử nghiệm", deduction: 3 }],
  });
  store.assignTaToClass("browser-review-ta", group);
  store.assignTaToClass("browser-second-ta", group);
  store.enrollStudent("browser-review-student", group);
  const app = await built.createHttpApi({
    store,
    queue,
    reviews: queue.reviews,
    now: () => now,
    staticRoot: resolve("dist/web"),
    classDatabasePath: database,
    identityDatabasePath: database,
  });
  await app.listen(0, "127.0.0.1");
  const baseURL = await app.getUrl();
  const student = await browser.newPage({ baseURL, timezoneId: "UTC" });
  const ta = await browser.newPage({ baseURL, timezoneId: "UTC" });
  const secondTa = await browser.newPage({ baseURL, timezoneId: "UTC" });
  try {
    await signIn(student, `/#/labs/${lab}`, "student:browser-review-student");
    await student.getByLabel("Mã nguồn C++17").fill(source);
    const receiptResponse = student.waitForResponse(
      (response) =>
        response.status() === 202 &&
        response.url().endsWith(`/labs/${lab}/submissions`),
    );
    await student.getByRole("button", { name: "Nộp bài", exact: true }).click();
    const receipt = (await (await receiptResponse).json()) as { id: string };
    await expect(student.locator(".result.pending")).toHaveText(
      "Đang xếp hàng",
    );
    const claim = queue.claim(now.getTime(), 60_000);
    if (!claim || claim.id !== receipt.id)
      throw new Error("Missing known submission claim");
    queue.complete(claim, { verdict: "AC", tests: [{ verdict: "AC" }] }, [
      {
        constraint: "C1",
        method: "hard-rule",
        verdict: "violation",
        evidence: [{ line: 1, text: source }],
      },
    ]);
    now = deadline;
    await expect(student.locator(".result .verdict")).toHaveText("AC");

    await signIn(
      ta,
      `/#/labs/${lab}?submission=${receipt.id}&constraint=C1`,
      "ta:browser-review-ta",
    );
    await expect(
      ta.getByRole("button", { name: "Công bố điểm", exact: true }),
    ).toBeDisabled();
    await signIn(
      secondTa,
      `/#/labs/${lab}?submission=${receipt.id}&constraint=C1`,
      "ta:browser-second-ta",
    );
    await secondTa
      .getByLabel("Lý do", { exact: true })
      .fill("Quyết định được mở ở phiên bản cũ.");
    await ta
      .getByLabel("Lý do", { exact: true })
      .fill("Xác nhận trừ 3 điểm cho tình huống thử.");
    await ta.getByRole("button", { name: "Xác nhận vi phạm" }).click();
    const release = ta.getByRole("button", {
      name: "Công bố điểm",
      exact: true,
    });
    await expect(release).toBeEnabled();
    const staleDecision = secondTa.waitForResponse(
      (response) =>
        response.url().endsWith(`/reviews/${receipt.id}/C1/decision`) &&
        response.request().method() === "PUT",
    );
    await secondTa.getByRole("button", { name: "Xác nhận vi phạm" }).click();
    expect((await staleDecision).status()).toBe(409);
    await release.click();
    await ta
      .getByRole("dialog")
      .getByRole("button", { name: "Công bố điểm" })
      .click();
    await expect(ta.getByText(/Đã công bố lúc/)).toBeVisible();

    await student.getByRole("link", { name: "Điểm của tôi" }).click();
    await student.getByText(/Lab có khiếu nại ·/).click();
    await expect(student.getByText("7/10", { exact: true })).toBeVisible();
    await student.getByRole("button", { name: "Khiếu nại khoản trừ" }).click();
    await student
      .getByLabel("Lý do khiếu nại")
      .fill("Xin đối chiếu lại dòng bằng chứng.");
    await student.getByRole("button", { name: "Gửi khiếu nại" }).click();
    await expect(
      student.getByRole("link", { name: "Đã gửi khiếu nại" }),
    ).toBeVisible();

    await ta.goto(`/#/classes/${group}/appeals`);
    await ta.getByRole("link", { name: "Ràng buộc thử nghiệm" }).click();
    await ta.getByLabel("Quyết định", { exact: true }).selectOption("accepted");
    await ta
      .getByLabel("Lý do quyết định")
      .fill("Đã đối chiếu và gỡ khoản trừ.");
    await ta.getByRole("button", { name: "Lưu quyết định" }).click();
    await expect(
      ta.getByText("Điểm 7/10 → 10/10", { exact: true }),
    ).toBeVisible();
    await expect(
      ta.getByText("browser-review-ta", { exact: true }),
    ).toBeVisible();
    await expect(
      ta.locator("time[datetime='" + deadline.toISOString() + "']"),
    ).toBeVisible();

    // The open grade page updates by itself.
    await expect(student.getByText("10/10", { exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      student.getByText(/Đã đối chiếu và gỡ khoản trừ/),
    ).toBeVisible();
    await expect(
      student.getByRole("link", { name: "Khoản trừ đã gỡ, xem khiếu nại" }),
    ).toBeVisible();

    const notifications = student.getByRole("link", { name: /^Thông báo/ });
    await notifications.click();
    await expect(student.getByRole("status")).toHaveText("3 chưa đọc");
    await expect(student.getByText("Sắp hết hạn nộp bài")).toBeVisible();
    await expect(student.getByText("Điểm lab đã được công bố")).toBeVisible();
    const resolvedAppeal = student
      .getByRole("listitem")
      .filter({ hasText: "Khiếu nại đã được giải quyết" });
    await resolvedAppeal
      .getByRole("button", { name: "Đánh dấu đã đọc" })
      .click();
    await expect(student.getByRole("status")).toHaveText("2 chưa đọc");
    await resolvedAppeal.getByRole("link", { name: "Mở khiếu nại" }).click();
    await expect(
      student.getByText("Điểm 7/10 → 10/10", { exact: true }),
    ).toBeVisible();
    await expect(
      student.getByText("browser-review-ta", { exact: true }),
    ).toBeVisible();
    await expect(
      student.locator("time[datetime='" + deadline.toISOString() + "']"),
    ).toBeVisible();

    await ta.goto(`/#/classes/${group}/gradebook`);
    const data = ta.waitForResponse((response) =>
      response.url().endsWith("/gradebook.csv"),
    );
    const download = ta.waitForEvent("download");
    await ta.getByRole("button", { name: "Tải CSV" }).click();
    const csv = await readFile(await (await download).path(), "utf8");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(',"10",');
    expect(csv.trimEnd().split("\r\n")).toHaveLength(2);
    expect(csv.slice(1)).toBe(await (await data).text());
  } finally {
    await student.context().close();
    await ta.context().close();
    await secondTa.context().close();
    await app.close();
    queue.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
