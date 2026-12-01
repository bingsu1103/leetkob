import "reflect-metadata";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { NestFactory } from "@nestjs/core";
import {
  ExpressAdapter,
  type NestExpressApplication,
} from "@nestjs/platform-express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AppealsModule } from "../backend/src/appeals/appeals.module.js";
import { AppealWorkflowService } from "../backend/src/appeals/application/appeal-workflow.service.js";
import type {
  Appeal,
  AppealGrade,
} from "../backend/src/appeals/domain/appeal.model.js";
import { SqliteAppealRepository } from "../backend/src/appeals/infrastructure/sqlite-appeal.repository.js";
import type { SqliteAppealGradeAccess } from "../backend/src/appeals/infrastructure/sqlite-appeal.repository.js";
import type { AuthenticatedUser } from "../backend/src/shared/domain/user.model.js";
import { configureHttpServer } from "../backend/src/shared/presentation/http/http-server.configuration.js";

const publishedAt = "2026-11-25T00:00:00.000Z";
const deadline = "2026-12-02T00:00:00.000Z";
const student = { role: "student", id: "student-a" } as const;
const classmate = { role: "student", id: "student-b" } as const;
const firstTa = { role: "ta", id: "ta-a" } as const;
const secondTa = { role: "ta", id: "ta-b" } as const;
const outsideTa = { role: "ta", id: "ta-outside" } as const;
const filing = { reason: "The first deduction should be removed." };
const acceptance = {
  decision: "accepted",
  reason: "The deduction does not apply.",
  expectedVersion: 1,
};
const initialGrade = {
  submissionId: "submission-a",
  labId: "lab-a",
  classId: "class-a",
  studentId: student.id,
  score: 6,
  revision: 1,
  publishedAt,
  deductions: [
    {
      constraint: "first",
      description: "First rule",
      deduction: 3,
      evidence: [],
      reason: "First deduction",
    },
    {
      constraint: "second",
      description: "Second rule",
      deduction: 1,
      evidence: [],
      reason: "Second deduction",
    },
  ] as const,
} satisfies AppealGrade;

let workspace: string;
let filename: string;
let database: DatabaseSync;
let clock: Date;
let workflow: AppealWorkflowService;

function insertGrade(connection: DatabaseSync, grade: AppealGrade) {
  connection
    .prepare("INSERT INTO fixture_grades VALUES (?, ?, ?)")
    .run(grade.submissionId, grade.revision, JSON.stringify(grade));
}

function isClassMember(
  connection: DatabaseSync,
  user: AuthenticatedUser,
  classId: string,
) {
  return Boolean(
    connection
      .prepare(
        "SELECT 1 FROM fixture_members WHERE class_id = ? AND user_id = ? AND role = ?",
      )
      .get(classId, user.id, user.role),
  );
}

const gradeAccess: SqliteAppealGradeAccess = {
  findGrade(connection, submissionId) {
    const row = connection
      .prepare(
        "SELECT grade FROM fixture_grades WHERE submission_id = ? ORDER BY revision DESC LIMIT 1",
      )
      .get(submissionId);
    return row && (JSON.parse(String(row.grade)) as AppealGrade);
  },
  appendGradeRevision: insertGrade,
  isClassMember,
  appendResolvedEvent(connection, event) {
    connection
      .prepare("INSERT INTO fixture_events VALUES (?, ?)")
      .run(event.id, JSON.stringify(event));
  },
};

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "leetkob-appeal-test-"));
  filename = join(workspace, "judging.sqlite");
  database = new DatabaseSync(filename);
  database.exec(`
    CREATE TABLE fixture_grades (
      submission_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      grade TEXT NOT NULL,
      PRIMARY KEY (submission_id, revision)
    ) STRICT;
    CREATE TABLE fixture_members (class_id TEXT, user_id TEXT, role TEXT) STRICT;
    CREATE TABLE fixture_events (id TEXT PRIMARY KEY, event TEXT NOT NULL) STRICT;
    INSERT INTO fixture_members VALUES
      ('class-a', 'student-a', 'student'), ('class-a', 'student-b', 'student'),
      ('class-a', 'ta-a', 'ta'), ('class-a', 'ta-b', 'ta'), ('class-b', 'ta-outside', 'ta');
  `);
  insertGrade(database, initialGrade);
  clock = new Date(publishedAt);
  workflow = new AppealWorkflowService(
    new SqliteAppealRepository(database, gradeAccess),
    () => clock,
  );
});

afterEach(() => {
  database.close();
  rmSync(workspace, { recursive: true, force: true });
});

function file(constraint = "first") {
  return workflow.file(student, initialGrade.submissionId, constraint, filing);
}

function grade() {
  return gradeAccess.findGrade(database, initialGrade.submissionId);
}

describe("published deduction appeals", () => {
  it.each([publishedAt, "2026-12-01T23:59:59.000Z"])(
    "allows the owner to file at %s",
    (instant) => {
      clock = new Date(instant);
      expect(file()).toMatchObject({
        state: "pending",
        version: 1,
        decision: null,
        filedAt: instant,
        appealDeadline: deadline,
        filedGradeRevision: 1,
        constraintId: "first",
        deduction: { deduction: 3 },
      });
    },
  );

  it.each(["2026-11-24T23:59:59.999Z", deadline])(
    "closes the appeal window at %s",
    (instant) => {
      clock = new Date(instant);
      expect(() => file()).toThrow(
        expect.objectContaining({ code: "appeal-window-closed" }),
      );
      expect(workflow.listMine(student).items).toEqual([]);
    },
  );

  it("hides missing and out-of-scope deductions, unpublished grades and class appeals", () => {
    expect(() =>
      workflow.file(classmate, "submission-a", "first", filing),
    ).toThrow(expect.objectContaining({ code: "appeal-not-found" }));
    expect(() =>
      workflow.file(student, "unpublished", "first", filing),
    ).toThrow(expect.objectContaining({ code: "appeal-not-found" }));
    expect(() => file("not-deducted")).toThrow(
      expect.objectContaining({ code: "appeal-not-found" }),
    );
    const appeal = file();
    expect(() => workflow.get(classmate, appeal.id)).toThrow(
      expect.objectContaining({ code: "appeal-not-found" }),
    );
    expect(() => workflow.get(outsideTa, appeal.id)).toThrow(
      expect.objectContaining({ code: "appeal-not-found" }),
    );
    expect(() => workflow.listClass(outsideTa, "class-a")).toThrow(
      expect.objectContaining({ code: "appeal-not-found" }),
    );
    expect(() => workflow.resolve(outsideTa, appeal.id, acceptance)).toThrow(
      expect.objectContaining({ code: "appeal-not-found" }),
    );
    expect(workflow.get(firstTa, appeal.id)).toEqual(appeal);
    expect(workflow.listClass(firstTa, "class-a").items).toEqual([appeal]);
    expect(workflow.listMine(classmate).items).toEqual([]);
  });

  it("keeps one filing per deduction and replays a matching request after the window closes", () => {
    const appeal = file();
    const forSecondDeduction = file("second");
    expect(appeal.id).not.toBe(forSecondDeduction.id);
    clock = new Date(deadline);
    expect(file()).toEqual(appeal);
    expect(() =>
      workflow.file(student, "submission-a", "first", {
        reason: "Different reason",
      }),
    ).toThrow(expect.objectContaining({ code: "appeal-conflict" }));
    expect(workflow.listMine(student).items).toHaveLength(2);
  });

  it("rejects malformed reasons and decisions without writing state", () => {
    expect(() =>
      workflow.file(student, "submission-a", "first", { reason: " " }),
    ).toThrow(expect.objectContaining({ code: "invalid-appeal" }));
    expect(() =>
      workflow.file(student, "submission-a", "first", {
        reason: "reason\0other",
      }),
    ).toThrow(expect.objectContaining({ code: "invalid-appeal" }));
    const appeal = file();
    expect(() =>
      workflow.resolve(firstTa, appeal.id, {
        ...acceptance,
        expectedVersion: 1.5,
      }),
    ).toThrow(expect.objectContaining({ code: "invalid-appeal" }));
    expect(() =>
      workflow.resolve(firstTa, appeal.id, {
        ...acceptance,
        decision: "reopen",
      }),
    ).toThrow(expect.objectContaining({ code: "invalid-appeal" }));
    expect(workflow.get(firstTa, appeal.id)).toEqual(appeal);
  });

  it("rejects stale versions and records a rejection without revising the grade", () => {
    const appeal = file();
    const rejection = {
      decision: "rejected",
      reason: "The published evidence supports the deduction.",
      expectedVersion: 1,
    };
    expect(() =>
      workflow.resolve(firstTa, appeal.id, {
        ...rejection,
        expectedVersion: 2,
      }),
    ).toThrow(expect.objectContaining({ code: "stale-appeal" }));
    const resolved = workflow.resolve(firstTa, appeal.id, rejection);
    expect(resolved).toMatchObject({
      state: "rejected",
      version: 2,
      decision: {
        reason: rejection.reason,
        decidedBy: firstTa.id,
        previousScore: 6,
        score: 6,
        gradeRevision: 1,
      },
    });
    expect(workflow.resolve(firstTa, appeal.id, rejection)).toEqual(resolved);
    expect(() => workflow.resolve(firstTa, appeal.id, acceptance)).toThrow(
      expect.objectContaining({ code: "appeal-conflict" }),
    );
    expect(grade()).toEqual(initialGrade);
    expect(
      database.prepare("SELECT count(*) AS count FROM fixture_events").get(),
    ).toEqual({ count: 1 });
  });

  it("accepts once across two database connections and records the grade adjustment", async () => {
    const appeal = file();
    const otherDatabase = new DatabaseSync(filename);
    try {
      const otherWorkflow = new AppealWorkflowService(
        new SqliteAppealRepository(otherDatabase, gradeAccess),
        () => clock,
      );
      const [first, second] = await Promise.allSettled([
        Promise.resolve().then(() =>
          workflow.resolve(firstTa, appeal.id, acceptance),
        ),
        Promise.resolve().then(() =>
          otherWorkflow.resolve(secondTa, appeal.id, {
            ...acceptance,
            reason: "Independent decision",
          }),
        ),
      ]);
      expect(first).toMatchObject({
        status: "fulfilled",
        value: {
          state: "accepted",
          version: 2,
          decision: {
            reason: acceptance.reason,
            decidedBy: firstTa.id,
            previousScore: 6,
            score: 9,
            gradeRevision: 2,
          },
        },
      });
      expect(second).toMatchObject({
        status: "rejected",
        reason: { code: "appeal-conflict" },
      });
      expect(workflow.resolve(firstTa, appeal.id, acceptance)).toEqual(
        workflow.get(student, appeal.id),
      );
      expect(file()).toEqual(workflow.get(student, appeal.id));
      expect(grade()).toEqual({
        ...initialGrade,
        score: 9,
        revision: 2,
        deductions: [initialGrade.deductions[1]],
      });
      expect(
        database
          .prepare(
            "SELECT previous_score, score, reason, decided_by FROM appeal_audit",
          )
          .all(),
      ).toEqual([
        {
          previous_score: 6,
          score: 9,
          reason: acceptance.reason,
          decided_by: firstTa.id,
        },
      ]);
      const events = database.prepare("SELECT event FROM fixture_events").all();
      expect(
        events.map((row) => JSON.parse(String(row.event)) as unknown),
      ).toMatchObject([
        {
          kind: "appeal.resolved",
          subjectId: appeal.id,
          occurredAt: publishedAt,
          classId: "class-a",
          recipientId: student.id,
        },
      ]);
    } finally {
      otherDatabase.close();
    }
  });

  it("recalculates from remaining deductions when another appeal changes the same grade", () => {
    const first = file();
    const second = file("second");
    workflow.resolve(firstTa, first.id, acceptance);
    workflow.resolve(secondTa, second.id, acceptance);
    expect(grade()).toEqual({
      ...initialGrade,
      score: 10,
      revision: 3,
      deductions: [],
    });
  });

  it("recalculates from the deduction total when the previous score was floored at zero", () => {
    insertGrade(database, {
      ...initialGrade,
      revision: 2,
      score: 0,
      deductions: [
        initialGrade.deductions[0],
        { ...initialGrade.deductions[1], deduction: 8 },
      ],
    });
    const appeal = file();
    const resolved = workflow.resolve(firstTa, appeal.id, acceptance);
    expect(resolved.decision).toMatchObject({
      previousScore: 0,
      score: 2,
      gradeRevision: 3,
    });
    expect(grade()?.score).toBe(2);
  });

  it.each(["fixture_grades", "appeal_audit", "fixture_events"])(
    "rolls back the appeal when writing to %s fails",
    (table) => {
      const appeal = file();
      database.exec(
        `CREATE TRIGGER block_write BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END`,
      );
      expect(() => workflow.resolve(firstTa, appeal.id, acceptance)).toThrow(
        /synthetic failure/,
      );
      expect(workflow.get(student, appeal.id)).toEqual(appeal);
      expect(grade()).toEqual(initialGrade);
      expect(
        database.prepare("SELECT count(*) AS count FROM appeal_audit").get(),
      ).toEqual({ count: 0 });
      expect(
        database.prepare("SELECT count(*) AS count FROM fixture_events").get(),
      ).toEqual({ count: 0 });
      database.exec("DROP TRIGGER block_write");
      expect(workflow.resolve(firstTa, appeal.id, acceptance).state).toBe(
        "accepted",
      );
    },
  );

  it("serves filing, scoped lists, detail, and resolution through the HTTP module", async () => {
    const app = await NestFactory.create<NestExpressApplication>(
      AppealsModule.register(
        new SqliteAppealRepository(database, gradeAccess),
        () => clock,
      ),
      new ExpressAdapter(),
      { logger: false, bodyParser: false },
    );
    try {
      configureHttpServer(app, { authorizeLabCreation: () => undefined });
      await app.listen(0, "127.0.0.1");
      const base = await app.getUrl();
      const studentHeaders = {
        authorization: "Bearer student:student-a",
        "content-type": "application/json",
      };
      const taHeaders = {
        authorization: "Bearer ta:ta-a",
        "content-type": "application/json",
      };
      const created = await fetch(
        `${base}/submissions/submission-a/deductions/first/appeals`,
        {
          method: "POST",
          headers: studentHeaders,
          body: JSON.stringify(filing),
        },
      );
      expect(created.status).toBe(201);
      expect(created.headers.get("cache-control")).toBe("no-store");
      const appeal = (await created.json()) as Appeal;
      expect(appeal).toMatchObject({ state: "pending", version: 1 });

      const [personal, classList, denied] = await Promise.all([
        fetch(`${base}/me/appeals`, { headers: studentHeaders }),
        fetch(`${base}/classes/class-a/appeals`, { headers: taHeaders }),
        fetch(`${base}/classes/class-a/appeals`, { headers: studentHeaders }),
      ]);
      expect(personal.status).toBe(200);
      expect(await personal.json()).toEqual({
        items: [appeal],
        nextCursor: null,
      });
      expect(classList.status).toBe(200);
      expect(await classList.json()).toEqual({
        items: [appeal],
        nextCursor: null,
      });
      expect(denied.status).toBe(403);
      expect(denied.headers.get("content-type")).toContain(
        "application/problem+json",
      );
      await denied.text();

      const updated = await fetch(`${base}/appeals/${appeal.id}/decision`, {
        method: "PUT",
        headers: taHeaders,
        body: JSON.stringify(acceptance),
      });
      expect(updated.status).toBe(200);
      const resolved: unknown = await updated.json();
      expect(resolved).toMatchObject({
        state: "accepted",
        version: 2,
        decision: { score: 9 },
      });
      const detail = await fetch(`${base}/appeals/${appeal.id}`, {
        headers: studentHeaders,
      });
      expect(detail.status).toBe(200);
      expect(await detail.json()).toEqual(resolved);
    } finally {
      await app.close();
    }
  });
});
