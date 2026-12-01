import "reflect-metadata";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  ExpressAdapter,
  type NestExpressApplication,
} from "@nestjs/platform-express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PreflightDraftSnapshot } from "../backend/src/judging/application/preflight-queue.port.js";
import {
  LabPreflightService,
  judgeNextPreflight,
} from "../backend/src/judging/application/judge-preflight.use-case.js";
import type { JudgeSubmission } from "../backend/src/judging/application/submission-judge.port.js";
import type { JudgeResult } from "../backend/src/judging/domain/judge.model.js";
import { SqlitePreflightQueue } from "../backend/src/judging/infrastructure/sqlite-preflight.adapter.js";
import { LabPreflightController } from "../backend/src/labs/presentation/lab-preflight.controller.js";
import { configureHttpServer } from "../backend/src/shared/presentation/http/http-server.configuration.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

const ta = { id: "synthetic-ta", role: "ta" } as const;
const referenceSource = "reference fixture";
const caughtSource = "rejected by one case";
const missedSource = "accepted by all cases";
const payload = {
  draftVersion: 1,
  referenceSource,
  incorrectSamples: [
    { label: "Caught sample", source: caughtSource },
    { label: "Missed sample", source: missedSource },
  ],
};
const tests = [
  { input: "private fixture input one", expectedOutput: "private fixture one" },
  { input: "private fixture input two", expectedOutput: "private fixture two" },
];
const passes: JudgeResult = {
  verdict: "AC",
  tests: [{ verdict: "AC" }, { verdict: "AC" }],
};
const failsSecond: JudgeResult = {
  verdict: "WA",
  tests: [{ verdict: "AC" }, { verdict: "WA" }],
};
const reportWithoutSamples = {
  referenceVerdicts: {
    verdict: "AC",
    tests: [
      { test: 1, verdict: "AC" },
      { test: 2, verdict: "AC" },
    ],
  },
  samples: [],
  warnings: [],
} as const;

describe("lab preflight", () => {
  let directory: string;
  let database: string;
  let queue: SqlitePreflightQueue;
  let service: LabPreflightService;
  let draft: PreflightDraftSnapshot;
  let authorized: boolean;
  let now: number;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "leetkob-preflight-test-"));
    database = join(directory, "judge.sqlite");
    new SqliteSubmissionQueue(database).close();
    queue = new SqlitePreflightQueue(database);
    now = 1000;
    draft = { version: 1, tests };
    authorized = true;
    service = new LabPreflightService(
      (user, id) =>
        authorized && user.id === ta.id && id === "draft-1" ? draft : undefined,
      queue,
      () => now,
    );
  });

  afterEach(() => {
    queue?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function submit(body: unknown = payload, key = "preflight-1") {
    return service.submit(ta, "draft-1", key, body);
  }

  it("snapshots cases and warns only about a wholly accepted incorrect sample", async () => {
    const queued = submit();
    expect(queued).toEqual({
      id: expect.any(String) as unknown,
      status: "queued",
    });
    expect(service.read(ta, "draft-1", queued.id)).toEqual({
      status: "queued",
      draftVersion: 1,
      stale: false,
      referenceVerdicts: null,
      samples: [],
      warnings: [],
    });
    draft = {
      version: 2,
      tests: [{ input: "replacement", expectedOutput: "replacement" }],
    };
    const outputs = new Map([
      [referenceSource, passes],
      [caughtSource, failsSecond],
      [missedSource, passes],
    ]);
    const judge: JudgeSubmission = (source, cases) => {
      expect(cases).toEqual(tests);
      const result = outputs.get(source);
      if (!result) throw new Error("Unexpected fixture");
      return Promise.resolve({ ...result, stderr: "private diagnostic" });
    };

    await expect(judgeNextPreflight(queue, judge, () => now)).resolves.toBe(
      true,
    );

    const report = service.read(ta, "draft-1", queued.id);
    expect(report).toEqual({
      status: "completed",
      draftVersion: 1,
      stale: true,
      referenceVerdicts: reportWithoutSamples.referenceVerdicts,
      samples: [
        {
          label: "Caught sample",
          verdict: "WA",
          tests: [
            { test: 1, verdict: "AC" },
            { test: 2, verdict: "WA" },
          ],
        },
        {
          label: "Missed sample",
          verdict: "AC",
          tests: [
            { test: 1, verdict: "AC" },
            { test: 2, verdict: "AC" },
          ],
        },
      ],
      warnings: [{ code: "incorrect-sample-passed", label: "Missed sample" }],
    });
    expect(JSON.stringify(report)).not.toContain("private");
    const studentReader = new DatabaseSync(database, { readOnly: true });
    try {
      expect(
        studentReader
          .prepare("SELECT COUNT(*) AS count FROM submissions")
          .get(),
      ).toEqual({ count: 0 });
      expect(
        studentReader
          .prepare("SELECT request, tests FROM lab_preflight_runs WHERE id = ?")
          .get(queued.id),
      ).toEqual({ request: null, tests: null });
    } finally {
      studentReader.close();
    }
  });

  it("preserves the reference's failed case index and compile-only verdict", async () => {
    const wa = submit({ ...payload, incorrectSamples: [] }, "wrong-answer");
    const ce = submit({ ...payload, incorrectSamples: [] }, "compile-error");

    await judgeNextPreflight(
      queue,
      () => Promise.resolve(failsSecond),
      () => now,
    );
    await judgeNextPreflight(
      queue,
      () => Promise.resolve({ verdict: "CE", tests: [] }),
      () => now,
    );

    expect(service.read(ta, "draft-1", wa.id).referenceVerdicts).toEqual({
      verdict: "WA",
      tests: [
        { test: 1, verdict: "AC" },
        { test: 2, verdict: "WA" },
      ],
    });
    expect(service.read(ta, "draft-1", ce.id).referenceVerdicts).toEqual({
      verdict: "CE",
      tests: [],
    });
  });

  it("replays the original receipt after editing the draft or restarts", () => {
    const first = submit();
    const restarted = new SqlitePreflightQueue(database);
    try {
      const restartedService = new LabPreflightService(
        () => ({ ...draft, version: 2 }),
        restarted,
      );
      expect(
        restartedService.submit(ta, "draft-1", "preflight-1", payload),
      ).toEqual(first);
      expect(() =>
        restartedService.submit(ta, "draft-1", "preflight-1", {
          ...payload,
          referenceSource: "new fixture",
        }),
      ).toThrow("idempotency-conflict");
      expect(() =>
        restartedService.submit(ta, "draft-1", "new-key", payload),
      ).toThrow("draft-version-conflict");
    } finally {
      restarted.close();
    }
  });

  it("checks current class membership even before an idempotent replay", () => {
    const received = submit();
    authorized = false;

    expect(() => submit()).toThrow("preflight-not-found");
    expect(() => service.read(ta, "draft-1", received.id)).toThrow(
      "preflight-not-found",
    );
    expect(() =>
      service.read({ id: ta.id, role: "student" }, "draft-1", received.id),
    ).toThrow("preflight-not-found");
    expect(() => service.read(null, "draft-1", received.id)).toThrow(
      "authentication-required",
    );
    authorized = true;
    expect(() => service.read(ta, "draft-1", "missing-run")).toThrow(
      "preflight-not-found",
    );
  });

  it("rejects unavailable or malformed work before it can be judged", () => {
    expect(() => submit({ ...payload, draftVersion: 0 })).toThrow(
      "invalid-preflight",
    );
    expect(() =>
      submit({ ...payload, referenceSource: "界".repeat(23_000) }),
    ).toThrow("invalid-preflight");
    expect(() =>
      submit({
        ...payload,
        incorrectSamples: [
          payload.incorrectSamples[0],
          payload.incorrectSamples[0],
        ],
      }),
    ).toThrow("invalid-preflight");
    expect(() => submit(payload, "bad key")).toThrow("invalid-preflight");
    draft = { ...draft, tests: [] };
    expect(() => submit()).toThrow("invalid-preflight");
    expect(queue.claim(now, 100)).toBeUndefined();
  });

  it("bounds waiting work and permits receipt replay at the limit", () => {
    const first = submit();
    for (let index = 2; index <= 5; index += 1)
      submit(payload, `preflight-${index}`);

    expect(() => submit(payload, "preflight-6")).toThrow("preflight-limit");
    expect(submit()).toEqual(first);
  });

  it("allows only a current lease to renew or commit the report", () => {
    const received = submit();
    const waiting = submit(payload, "next-preflight");
    const expired = queue.claim(now, 100)!;
    const otherWorker = new SqlitePreflightQueue(database);
    try {
      expect(otherWorker.claim(now + 99, 100)).toBeUndefined();
      now += 100;
      expect(queue.renew(expired, now, 100)).toBe(false);
      expect(queue.complete(expired, reportWithoutSamples, now)).toBe(false);
      const current = otherWorker.claim(now, 100)!;
      expect(current.id).toBe(received.id);
      expect(current.token).not.toBe(expired.token);
      expect(queue.complete(expired, reportWithoutSamples, now)).toBe(false);
      expect(otherWorker.complete(current, reportWithoutSamples, now)).toBe(
        true,
      );
      expect(otherWorker.complete(current, reportWithoutSamples, now)).toBe(
        false,
      );
      expect(service.read(ta, "draft-1", received.id).status).toBe("completed");
      expect(otherWorker.claim(now, 100)?.id).toBe(waiting.id);
    } finally {
      otherWorker.close();
    }
  });

  it("returns to retrying after infrastructure failure without writing a verdict", async () => {
    const { id } = submit({ ...payload, incorrectSamples: [] });
    const clock = () => now;

    await expect(
      judgeNextPreflight(
        queue,
        () => Promise.reject(new Error("private Docker error")),
        clock,
      ),
    ).resolves.toBe(true);
    expect(service.read(ta, "draft-1", id)).toMatchObject({
      status: "retrying",
      referenceVerdicts: null,
      samples: [],
    });
    await expect(
      judgeNextPreflight(queue, () => Promise.resolve(passes), clock),
    ).resolves.toBe(false);

    now += 60_000;
    await expect(
      judgeNextPreflight(queue, () => Promise.resolve(passes), clock),
    ).resolves.toBe(true);
    expect(service.read(ta, "draft-1", id)).toMatchObject({
      status: "completed",
      referenceVerdicts: reportWithoutSamples.referenceVerdicts,
    });
  });

  it("does not accept incomplete test execution as a successful sample", async () => {
    const { id } = submit({
      ...payload,
      incorrectSamples: [{ label: "Partial", source: caughtSource }],
    });
    const judge: JudgeSubmission = (source) =>
      Promise.resolve(
        source === referenceSource
          ? passes
          : { verdict: "AC", tests: [{ verdict: "AC" }] },
      );

    await judgeNextPreflight(queue, judge, () => now);

    expect(service.read(ta, "draft-1", id)).toMatchObject({
      status: "retrying",
      referenceVerdicts: null,
      warnings: [],
    });
  });

  it("renews a long-running lease so another worker cannot reclaim it", async () => {
    vi.useFakeTimers();
    const { id } = submit({ ...payload, incorrectSamples: [] });
    let finish!: (result: JudgeResult) => void;
    const pending = new Promise<JudgeResult>((resolve) => {
      finish = resolve;
    });
    const judging = judgeNextPreflight(
      queue,
      () => pending,
      () => now,
    );
    try {
      for (let tick = 0; tick < 4; tick += 1) {
        now += 20_000;
        await vi.advanceTimersByTimeAsync(20_000);
      }
      expect(queue.claim(now, 60_000)).toBeUndefined();
      expect(service.read(ta, "draft-1", id).status).toBe("running");
    } finally {
      finish(passes);
      await judging;
      vi.useRealTimers();
    }
    expect(service.read(ta, "draft-1", id).status).toBe("completed");
  });

  it("returns a private HTTP receipt and indistinguishable 404s", async () => {
    @Module({
      controllers: [LabPreflightController],
      providers: [{ provide: LabPreflightService, useValue: service }],
    })
    class TestModule {}
    const app = await NestFactory.create<NestExpressApplication>(
      TestModule,
      new ExpressAdapter(),
      { logger: false, bodyParser: false },
    );
    configureHttpServer(app, { authorizeLabCreation: () => undefined });
    await app.listen(0, "127.0.0.1");
    try {
      const origin = await app.getUrl();
      const collection = `${origin}/lab-drafts/draft-1/preflight-runs`;
      const headers = { authorization: `Bearer ta:${ta.id}` };
      const submitted = await fetch(collection, {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
          "idempotency-key": "http-preflight",
        },
        body: JSON.stringify(payload),
      });
      const receipt = (await submitted.json()) as {
        id: string;
        status: string;
      };
      expect(submitted.status).toBe(202);
      expect(submitted.headers.get("cache-control")).toBe("no-store");
      const location = `/lab-drafts/draft-1/preflight-runs/${receipt.id}`;
      expect(submitted.headers.get("location")).toBe(location);
      expect(receipt).toEqual({
        id: expect.any(String) as unknown,
        status: "queued",
      });
      const endpoint = `${origin}${location}`;
      const report = await fetch(endpoint, { headers });
      expect(report.status).toBe(200);
      expect(report.headers.get("cache-control")).toBe("no-store");
      expect(await report.json()).toMatchObject({
        status: "queued",
        referenceVerdicts: null,
      });

      const missing = await fetch(`${collection}/missing-run`, { headers });
      const student = await fetch(endpoint, {
        headers: { authorization: "Bearer student:synthetic-student" },
      });
      expect([missing.status, student.status]).toEqual([404, 404]);
      expect([
        missing.headers.get("content-type"),
        student.headers.get("content-type"),
      ]).toEqual([
        "application/problem+json; charset=utf-8",
        "application/problem+json; charset=utf-8",
      ]);
      const missingDetails = (await missing.json()) as Record<string, unknown>;
      expect(await student.json()).toEqual({
        ...missingDetails,
        instance: location,
      });
    } finally {
      await app.close();
    }
  });

  it.runIf(process.env.JUDGE_SANDBOX_TEST === "1")(
    "finds a missed sample through the real isolated C++ judge",
    async () => {
      const { judgeInDocker } = await import(
        "../backend/src/judging/infrastructure/docker-cpp-sandbox.adapter.js"
      );
      draft = {
        version: 1,
        tests: [
          { input: "1\n", expectedOutput: "1\n" },
          { input: "2\n", expectedOutput: "2\n" },
        ],
      };
      const reference =
        '#include <iostream>\nint main() { int n; std::cin >> n; std::cout << n << "\\n"; }';
      const { id } = submit({
        draftVersion: 1,
        referenceSource: reference,
        incorrectSamples: [
          {
            label: "Always one",
            source: '#include <iostream>\nint main() { std::cout << "1\\n"; }',
          },
          {
            label: "Only handles one and two",
            source:
              '#include <iostream>\nint main() { int n; std::cin >> n; std::cout << (n == 1 || n == 2 ? n : 0) << "\\n"; }',
          },
        ],
      });

      await judgeNextPreflight(queue, judgeInDocker, () => now);

      expect(service.read(ta, "draft-1", id)).toMatchObject({
        status: "completed",
        referenceVerdicts: { verdict: "AC" },
        samples: [
          { label: "Always one", verdict: "WA" },
          { label: "Only handles one and two", verdict: "AC" },
        ],
        warnings: [
          {
            code: "incorrect-sample-passed",
            label: "Only handles one and two",
          },
        ],
      });
    },
    60_000,
  );
});
