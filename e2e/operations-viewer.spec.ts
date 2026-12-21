import { expect, test } from "@playwright/test";

test("a viewer reaches only operations pages and looks up a submission trace", async ({
  page,
  request,
}) => {
  const submitted = await request.post("/labs/demo-echo/submissions", {
    headers: {
      authorization: "Bearer student:demo-other-student",
      "idempotency-key": "viewer-trace",
    },
    data: { source: "int main() {}" },
  });
  expect(submitted.status()).toBe(202);
  const { id } = (await submitted.json()) as { id: string };

  const refused: string[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (response.status() >= 400 && pathname !== "/auth/session")
      refused.push(pathname);
  });
  await page.goto("/#/me/submissions");
  await page.getByRole("button", { name: "Dùng mã truy cập PA#3" }).click();
  await page.getByLabel("Mã truy cập").fill("viewer:marker");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();

  await expect(
    page.getByRole("heading", { name: "Bảng số liệu" }),
  ).toBeVisible();
  await expect(page.getByText("Bài đang chờ")).toBeVisible();
  await expect(page.getByRole("link", { name: "Lớp của tôi" })).toHaveCount(0);

  await page.getByRole("textbox", { name: "Mã bài nộp" }).fill(id);
  await page.getByRole("button", { name: "Xem trace" }).click();
  await expect(
    page.getByRole("table", { name: "Các bước chấm" }),
  ).toContainText("submission.received");
  expect(refused).toEqual([]);

  const submission = await request.get(`/submissions/${id}`, {
    headers: { authorization: "Bearer viewer:marker" },
  });
  expect(submission.status()).toBe(401);
});
