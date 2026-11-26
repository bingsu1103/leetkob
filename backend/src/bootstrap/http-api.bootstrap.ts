import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createHttpApi } from "./http-api.factory.js";
import { InMemoryLabRepository } from "../infrastructure/persistence/in-memory-lab.repository.js";
import { openSubmissionQueue } from "../infrastructure/persistence/sqlite-submission-queue.adapter.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
const store = new InMemoryLabRepository();
if (process.env.JUDGE_DEMO === "1") {
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("The development judge demo requires a loopback interface");
  }
  store.addLab({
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
  store.enrollStudent("demo-student", "demo-class");
}

process.umask(0o077);
const queue = openSubmissionQueue();
const staticRoot = resolve("dist/web");
const app = await createHttpApi({
  store,
  queue,
  logger: true,
  ...(existsSync(staticRoot) ? { staticRoot } : {}),
});
app.enableShutdownHooks();
app.getHttpServer().once("close", () => queue.close());

try {
  await app.listen(port, host);
} catch (error) {
  console.error(error);
  await app.close();
  process.exitCode = 1;
}
