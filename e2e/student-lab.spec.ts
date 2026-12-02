import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";

import type { createHttpApi } from "../backend/src/bootstrap/http-api.factory.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import type { SubmissionHistoryPage } from "../backend/src/submissions/application/read-submission-history.use-case.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

const labId = "cross-device-lab";
const labTitle = "Bài thử qua hai trình duyệt";
const classId = "cpp-browser-class";
const constraint = "Dùng một hàm nhập số.";
const hiddenInput = "917283645";
const hiddenOutput = "1834567290";
const username = "cross-device-student";
const password = "synthetic-cross-device-passphrase";
const submissionsPath = `/labs/${labId}/submissions`;

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "leetkob-browser-history-"));
  const path = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(path);
  const queue = new SqliteSubmissionQueue(path);
  let now = new Date();
  const deadline = new Date(now.getTime() + 10 * 60_000);
  let app: Awaited<ReturnType<typeof createHttpApi>> | undefined;
  let stopWorker: (() => Promise<void>) | undefined;

  async function close() {
    try {
      await stopWorker?.();
      await app?.close();
    } finally {
      queue.close();
      store.close();
      await rm(directory, { recursive: true, force: true });
    }
  }

  try {
    store.seedLab({
      id: labId,
      classId,
      title: labTitle,
      statement: "Đọc một số nguyên rồi in ra gấp đôi số đó.",
      deadline,
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
      tests: [
        { input: `${hiddenInput}\n`, expectedOutput: `${hiddenOutput}\n` },
      ],
      constraints: [{ id: "C1", text: constraint, deduction: 1 }],
    });
    const built = (await import(
      pathToFileURL(resolve("dist/bootstrap/http-api.factory.js")).href
    )) as { createHttpApi: typeof createHttpApi };
    app = await built.createHttpApi({
      store,
      queue,
      staticRoot: resolve("dist/web"),
      classDatabasePath: path,
      identityDatabasePath: path,
      now: () => now,
    });
    await app.listen(0, "127.0.0.1");
    if (process.env.LEETKOB_E2E_DOCKER === "1") {
      const worker = spawn(
        process.execPath,
        ["dist/bootstrap/judge-worker.bootstrap.js"],
        {
          env: { PATH: process.env.PATH, JUDGE_DB_PATH: path, MODEL_OFF: "1" },
          stdio: ["ignore", "ignore", "inherit"],
        },
      );
      const stopped = new Promise<void>((resolve) => {
        worker.once("close", () => resolve());
      });
      stopWorker = async () => {
        if (worker.exitCode === null && worker.signalCode === null)
          worker.kill("SIGTERM");
        await stopped;
      };
      await new Promise<void>((resolve, reject) => {
        worker.once("spawn", resolve);
        worker.once("error", reject);
      });
    }

    return {
      baseURL: await app.getUrl(),
      enroll: (accountId: string) => store.enrollStudent(accountId, classId),
      close,
      passDeadline: () => {
        now = deadline;
      },
      mark: (id: string, verdict: "AC" | "WA") => {
        if (stopWorker) return;
        const job = queue.claim(now.getTime(), 60_000);
        if (!job || job.id !== id) throw new Error("Expected the fixture job");
        expect(queue.complete(job, { verdict, tests: [{ verdict }] })).toBe(
          true,
        );
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

async function login(page: Page, path: string) {
  await page.goto(path);
  await page.getByLabel("Tên đăng nhập").fill(username);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

function submitted(response: Response) {
  return (
    new URL(response.url()).pathname === submissionsPath &&
    response.request().method() === "POST" &&
    response.status() === 202
  );
}

test("a student reopens the counted attempt on another browser", async ({
  browser,
}) => {
  const instance = await fixture();
  const contexts: BrowserContext[] = [];
  try {
    const firstContext = await browser.newContext({
      baseURL: instance.baseURL,
    });
    contexts.push(firstContext);
    const secondContext = await browser.newContext({
      baseURL: instance.baseURL,
    });
    contexts.push(secondContext);
    const first = await firstContext.newPage();
    const second = await secondContext.newPage();
    const account = await first.request.post("/admin/accounts", {
      headers: { authorization: "Bearer admin:browser-fixture" },
      data: { username, displayName: "Sinh viên thử nghiệm", role: "student" },
    });
    expect(account.status()).toBe(201);
    const {
      account: { id: studentId },
      activationCode,
    } = (await account.json()) as {
      account: { id: string };
      activationCode: string;
    };
    instance.enroll(studentId);
    const activated = await first.request.post("/auth/activate", {
      data: { code: activationCode, password },
    });
    expect(activated.status()).toBe(204);

    await login(first, "/");
    await first.getByRole("link", { name: classId }).click();
    await first.getByRole("link", { name: "Danh sách lab" }).click();
    await first.getByRole("link", { name: labTitle }).click();
    await expect(first.getByText(constraint)).toBeVisible();
    await expect(first.getByText(hiddenInput)).toHaveCount(0);
    await expect(first.getByText(hiddenOutput)).toHaveCount(0);

    const source = first.getByLabel("Mã nguồn C++17");
    const submit = first.getByRole("button", { name: "Nộp bài", exact: true });
    const upload = first.getByLabel("Tải tệp .cpp");
    await upload.setInputFiles({
      name: "too-large.cpp",
      mimeType: "text/plain",
      buffer: Buffer.from(`/* ${"ệ".repeat(22_000)} */`),
    });
    await expect(first.getByRole("alert")).toHaveText(
      "Chọn tệp .cpp không quá 64 KiB.",
    );
    await expect(source).toHaveValue("");
    const acceptedSource = `#include <iostream>
int readNumber() {
  int value = 0;
  std::cin >> value;
  return value;
}
int main() { std::cout << 2 * readNumber() << '\\n'; }`;
    await upload.setInputFiles({
      name: "echo.cpp",
      mimeType: "text/plain",
      buffer: Buffer.from(acceptedSource),
    });
    await expect(source).toHaveValue(acceptedSource);
    const accepted = first.waitForResponse(submitted);
    await submit.click();
    const { id: ac } = (await (await accepted).json()) as { id: string };
    instance.mark(ac, "AC");
    await expect(first.getByText("Chấp nhận", { exact: true })).toBeVisible();

    let droppedReceipt: string | undefined;
    await first.route(
      `**${submissionsPath}`,
      async (route) => {
        const response = await route.fetch({ maxRedirects: 0 });
        expect(response.status()).toBe(202);
        droppedReceipt = ((await response.json()) as { id: string }).id;
        await route.abort("failed");
      },
      { times: 1 },
    );
    const rejectedSource = "int main() { return 0; }";
    await source.fill(rejectedSource);
    await submit.click();
    await expect(first.getByRole("alert")).toHaveText(
      "Không kết nối được với máy chủ.",
    );
    await expect(source).toHaveValue(rejectedSource);

    const retried = first.waitForResponse(submitted);
    await submit.click();
    const { id: wa } = (await (await retried).json()) as { id: string };
    expect(wa).toBe(droppedReceipt);
    expect(wa).not.toBe(ac);
    instance.mark(wa, "WA");
    await expect(first.getByText("Sai kết quả", { exact: true })).toBeVisible();
    instance.passDeadline();

    await login(second, `/#/labs/${labId}/history`);
    const history = second.getByRole("list", { name: "Các lần nộp" });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history.getByRole("listitem").first()).toContainText("WA");
    await expect(history.getByRole("listitem").first()).toContainText(
      "Được tính điểm",
    );
    await expect(history.getByRole("listitem").last()).toContainText("AC");
    await expect(history.getByRole("listitem").last()).not.toContainText(
      "Được tính điểm",
    );
    const response = await second.request.get(`/labs/${labId}/my-submissions`);
    expect(response.ok()).toBe(true);
    const summary = await response.text();
    expect(summary).not.toMatch(/source|tests|review/);
    expect(summary).not.toContain(hiddenInput);
    expect(summary).not.toContain(hiddenOutput);
    const body = (await response.json()) as SubmissionHistoryPage;
    expect(
      body.items.map(({ id, verdict, isCounted }) => [id, verdict, isCounted]),
    ).toEqual([
      [wa, "WA", true],
      [ac, "AC", false],
    ]);

    for (const width of [375, 768, 1440]) {
      await second.setViewportSize({ width, height: 900 });
      await expect(history).toBeVisible();
      expect(
        await second.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    const olderAttempt = history.getByRole("link", { name: labTitle }).last();
    await olderAttempt.focus();
    await expect(olderAttempt).toBeFocused();
    await olderAttempt.press("Enter");
    await expect(second.getByText("Chấp nhận", { exact: true })).toBeVisible();
  } finally {
    try {
      await Promise.all(contexts.map((context) => context.close()));
    } finally {
      await instance.close();
    }
  }
});
