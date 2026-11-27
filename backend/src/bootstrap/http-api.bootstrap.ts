import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createHttpApi } from "./http-api.factory.js";
import { judgeDatabasePath } from "./judge-database.configuration.js";
import { SqliteLabRepository } from "../labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../submissions/infrastructure/sqlite-submission-queue.adapter.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
if (host !== "127.0.0.1" && host !== "::1") {
  throw new Error("The development API requires a loopback interface");
}

process.umask(0o077);
const store = new SqliteLabRepository(judgeDatabasePath);
if (process.env.JUDGE_DEMO === "1") {
  store.seedLab({
    id: "demo-echo",
    classId: "demo-class",
    title: "Echo an integer",
    deadline: new Date("2099-01-01T00:00:00Z"),
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
    tests: [
      { input: "42\n", expectedOutput: "42\n" },
      { input: "-7\n", expectedOutput: "-7\n" },
    ],
  });
  store.assignTaToClass("demo-ta", "demo-class");
  store.assignTaToClass("demo-other-ta", "other-demo-class");
  store.enrollStudent("demo-student", "demo-class");
  store.enrollStudent("demo-other-student", "demo-class");
}

const queue = new SqliteSubmissionQueue(judgeDatabasePath);
const staticRoot = resolve("dist/web");
const app = await createHttpApi({
  store,
  queue,
  reviews: queue.reviews,
  logger: true,
  ...(existsSync(staticRoot) ? { staticRoot } : {}),
});
app.enableShutdownHooks();
app.getHttpServer().once("close", () => {
  queue.close();
  store.close();
});

try {
  await app.listen(port, host);
} catch (error) {
  console.error(error);
  await app.close();
  process.exitCode = 1;
}
