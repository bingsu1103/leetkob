import { buildApp } from "./app.js";
import { createStore, enrollStudent } from "./domain.js";
import { openSubmissionQueue } from "./submission-queue.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
const store = createStore();
if (process.env.JUDGE_DEMO === "1") {
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("The development judge demo requires a loopback interface");
  }
  store.labs.set("demo-echo", {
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
  enrollStudent(store, "demo-student", "demo-class");
}

process.umask(0o077);
const queue = openSubmissionQueue();
const app = buildApp({ store, queue, logger: true });
app.addHook("onClose", (_app, done) => {
  queue.close();
  done();
});

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
