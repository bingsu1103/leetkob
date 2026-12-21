import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createHttpApi } from "./http-api.factory.js";
import { judgeDatabasePath } from "./judge-database.configuration.js";
import { SqliteLabRepository } from "../labs/infrastructure/sqlite-lab.repository.js";
import { MIN_SECRET_LENGTH } from "../shared/presentation/http/access-code.js";
import { SqliteSubmissionQueue } from "../submissions/infrastructure/sqlite-submission-queue.adapter.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
if (host !== "127.0.0.1" && host !== "::1") {
  throw new Error("The development API requires a loopback interface");
}

const accessCodeSecret = process.env.ACCESS_CODE_SECRET || undefined;
const labBudgetCap = Number(process.env.MODEL_SPENDING_CAP_USD_PER_LAB ?? 0.5);
if (process.env.NODE_ENV === "production" && accessCodeSecret === undefined) {
  throw new Error("A production API requires ACCESS_CODE_SECRET");
}
if (
  accessCodeSecret !== undefined &&
  accessCodeSecret.length < MIN_SECRET_LENGTH
) {
  throw new Error(
    `ACCESS_CODE_SECRET needs at least ${MIN_SECRET_LENGTH} characters`,
  );
}

const revisionFile = new URL("../revision", import.meta.url);
const revision = existsSync(revisionFile)
  ? readFileSync(revisionFile, "utf8").trim()
  : "unknown";
if (process.env.NODE_ENV === "production" && !/^[a-f0-9]{40}$/.test(revision)) {
  throw new Error("Production requires a clean Git release build");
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
  sloIntervalMs: 60_000,
  writeLog: (line) => console.log(line),
  revision,
  identityDatabasePath: judgeDatabasePath,
  classDatabasePath: judgeDatabasePath,
  identitySecureCookies: accessCodeSecret !== undefined,
  labBudgetCapUsd:
    Number.isFinite(labBudgetCap) && labBudgetCap >= 0 ? labBudgetCap : 0.5,
  ...(process.env.OPS_REPORT_DIR
    ? { operationsReportDirectory: process.env.OPS_REPORT_DIR }
    : {}),
  ...(accessCodeSecret === undefined ? {} : { accessCodeSecret }),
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
