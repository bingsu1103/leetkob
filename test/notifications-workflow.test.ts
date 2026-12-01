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

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { DeliverNotifications } from "../backend/src/notifications/application/deliver-notifications.use-case.js";
import { ReadCalendar } from "../backend/src/notifications/application/read-calendar.use-case.js";
import { ReadNotifications } from "../backend/src/notifications/application/read-notifications.use-case.js";
import { SqliteNotificationRepository } from "../backend/src/notifications/infrastructure/sqlite-notification.repository.js";
import type { AppealGradeCandidate } from "../backend/src/notifications/domain/notification.model.js";
import { NotificationsModule } from "../backend/src/notifications/notifications.module.js";
import { configureHttpServer } from "../backend/src/shared/presentation/http/http-server.configuration.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const student = { role: "student", id: "student-a" } as const;
const classmate = { role: "student", id: "student-b" } as const;
const due = "2026-12-07T11:00:00.000Z";
const appealDue = "2026-12-14T11:00:00.000Z";
let workspace: string;
let file: string;
let db: DatabaseSync;
let clock: Date;
let grades: AppealGradeCandidate[];
let repository: SqliteNotificationRepository;
let delivery: DeliverNotifications;
let inbox: ReadNotifications;
let calendar: ReadCalendar;

function seedLab(
  id: string,
  classId: string,
  deadline = due,
  publishedAt: string | null = null,
) {
  db.prepare(
    "INSERT INTO labs VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET record = excluded.record",
  ).run(
    id,
    classId,
    JSON.stringify({ id, classId, title: `Lab ${id}`, deadline, publishedAt }),
  );
}

function seedEvent(
  id: string,
  kind: string,
  subjectId: string,
  recipient: string | null = null,
) {
  db.prepare(
    "INSERT INTO app_outbox(id, kind, occurred_at, subject_id, class_id, recipient_id) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, kind, clock.toISOString(), subjectId, "class-a", recipient);
}

function seedAppeal(constraint: string, state = "pending") {
  db.prepare("INSERT INTO appeals VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    `appeal-${constraint}`,
    "submission-a",
    constraint,
    "class-a",
    student.id,
    state,
    JSON.stringify({ labId: "lab-a" }),
  );
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "leetkob-notifications-"));
  file = join(workspace, "judge.sqlite");
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE labs (id TEXT PRIMARY KEY, class_id TEXT, record TEXT NOT NULL) STRICT;
    CREATE TABLE lab_class_members (class_id TEXT, user_id TEXT, role TEXT) STRICT;
    CREATE TABLE submissions (id TEXT PRIMARY KEY, lab_id TEXT, student_id TEXT) STRICT;
    CREATE TABLE appeals (id TEXT PRIMARY KEY, submission_id TEXT, constraint_id TEXT, class_id TEXT, student_id TEXT, state TEXT, record TEXT) STRICT;
    INSERT INTO lab_class_members VALUES
      ('class-a', 'student-a', 'student'), ('class-a', 'student-b', 'student'),
      ('class-a', 'ta-a', 'ta'), ('class-b', 'ta-a', 'ta'), ('class-b', 'student-other', 'student');
  `);
  seedLab("lab-a", "class-a");
  seedLab("lab-b", "class-b");
  clock = new Date("2026-12-06T11:00:00.000Z");
  grades = [];
  repository = new SqliteNotificationRepository(
    db,
    (_database, { studentId, classId }) =>
      grades.filter(
        (grade) =>
          (!studentId || grade.studentId === studentId) &&
          (!classId || grade.classId === classId),
      ),
  );
  delivery = new DeliverNotifications(repository, () => clock);
  inbox = new ReadNotifications(repository, () => clock);
  calendar = new ReadCalendar(repository);
});

afterEach(() => {
  db.close();
  rmSync(workspace, { recursive: true, force: true });
});

describe("student notifications and calendar", () => {
  it("keeps a student's inbox private from a TA with the same legacy ID", () => {
    seedLab("lab-a", "class-a", due, clock.toISOString());
    seedEvent("publication-a", "lab.published", "lab-a");
    delivery.execute();
    const staff = { role: "ta", id: student.id } as const;
    const [notification] = inbox.list(student).items;
    expect(notification).toBeDefined();
    expect(inbox.list(staff)).toEqual({
      items: [],
      nextCursor: null,
      unreadCount: 0,
    });
    expect(() => inbox.markRead(staff, notification!.id)).toThrow(
      "notification-not-found",
    );
    expect(inbox.list(student).unreadCount).toBe(1);
  });

  it("rolls back a failed fan-out tick and delivers the publication once after reopening SQLite", () => {
    seedLab("lab-a", "class-a", due, clock.toISOString());
    db.exec(
      "INSERT INTO submissions VALUES ('submission-other', 'lab-b', 'student-other')",
    );
    seedEvent("publication-a", "lab.published", "lab-a");
    db.exec(`CREATE TRIGGER abort_delivery BEFORE INSERT ON notification_outbox_deliveries
      BEGIN SELECT RAISE(ABORT, 'delivery interrupted'); END`);
    expect(() => delivery.execute()).toThrow("delivery interrupted");
    expect(inbox.list(student).items).toEqual([]);
    expect(inbox.list(classmate).items).toEqual([]);
    db.exec("DROP TRIGGER abort_delivery");
    const restarted = new DatabaseSync(file);
    try {
      const recovered = new DeliverNotifications(
        new SqliteNotificationRepository(restarted),
        () => clock,
      );
      recovered.execute();
      recovered.execute();
    } finally {
      restarted.close();
    }
    expect(inbox.list(student)).toMatchObject({
      unreadCount: 1,
      items: [
        {
          kind: "lab.published",
          target: { kind: "lab", labId: "lab-a", classId: "class-a" },
        },
      ],
    });
    expect(inbox.list(classmate).unreadCount).toBe(1);
    expect(inbox.list({ role: "student", id: "student-other" }).items).toEqual(
      [],
    );
  });

  it("sends a submission reminder at the 24-hour boundary and ignores already submitted or removed students", () => {
    db.exec(
      "INSERT INTO submissions VALUES ('submission-b', 'lab-a', 'student-b')",
    );
    db.exec("DELETE FROM lab_class_members WHERE user_id = 'student-other'");
    clock = new Date("2026-12-06T10:59:59.999Z");
    delivery.execute();
    expect(inbox.list(student).items).toEqual([]);
    clock = new Date("2026-12-06T11:00:00.000Z");
    delivery.execute();
    delivery.execute();
    expect(inbox.list(student).items).toMatchObject([
      { kind: "lab-deadline-reminder", createdAt: clock.toISOString() },
    ]);
    expect(inbox.list(classmate).items).toEqual([]);
    expect(inbox.list({ role: "student", id: "student-other" }).items).toEqual(
      [],
    );
    seedLab("lab-a", "class-a", "2026-12-08T11:00:00.000Z");
    clock = new Date("2026-12-07T11:00:00.000Z");
    delivery.execute();
    expect(inbox.list(student).items).toHaveLength(2);
  });

  it("targets appeal reminders and resolution only to the grade owner", () => {
    seedLab("lab-a", "class-a", due, due);
    db.exec(
      "INSERT INTO submissions VALUES ('submission-a', 'lab-a', 'student-a')",
    );
    grades.push({
      classId: "class-a",
      labId: "lab-a",
      studentId: student.id,
      submissionId: "submission-a",
      publishedAt: due,
      deductions: [{ constraint: "first" }, { constraint: "second" }],
    });
    seedAppeal("first", "rejected");
    clock = new Date("2026-12-13T11:00:00.000Z");
    seedEvent("resolved-first", "appeal.resolved", "appeal-first", student.id);
    delivery.execute();
    delivery.execute();
    const items = inbox.list(student).items;
    expect(items).toHaveLength(2);
    expect(
      items.find((item) => item.kind === "appeal-deadline-reminder")?.target,
    ).toEqual({
      kind: "grade",
      classId: "class-a",
      labId: "lab-a",
      submissionId: "submission-a",
    });
    expect(
      items.find((item) => item.kind === "appeal.resolved")?.target,
    ).toEqual({
      kind: "appeal",
      classId: "class-a",
      labId: "lab-a",
      appealId: "appeal-first",
      submissionId: "submission-a",
    });
    expect(inbox.list(classmate).items).toEqual([]);
    seedAppeal("second");
    expect(
      calendar
        .execute(student, due, "2026-12-15T00:00:00.000Z")
        .items.map((item) => item.kind),
    ).toEqual(["lab-deadline"]);
  });

  it("redacts a revoked target and keeps the original read timestamp on retry", () => {
    seedLab("lab-a", "class-a", due, clock.toISOString());
    seedEvent("publication-a", "lab.published", "lab-a");
    delivery.execute();
    const [notification] = inbox.list(student).items;
    if (!notification) throw new Error("Expected a delivered notification");
    db.exec("DELETE FROM lab_class_members WHERE user_id = 'student-a'");
    expect(inbox.list(student).items).toMatchObject([
      { id: notification.id, target: null },
    ]);
    expect(() => inbox.markRead(classmate, notification.id)).toThrow(
      expect.objectContaining({ code: "notification-not-found" }),
    );
    const read = inbox.markRead(student, notification.id);
    expect(read.readAt).toBe(clock.toISOString());
    clock = new Date("2026-12-06T12:00:00.000Z");
    expect(inbox.markRead(student, notification.id)).toEqual(read);
    expect(inbox.list(student, undefined, "true")).toEqual({
      items: [],
      nextCursor: null,
      unreadCount: 0,
    });
  });

  it("returns UTC milestones only for classes the current user can view", () => {
    seedLab("lab-a", "class-a", due, due);
    grades.push({
      classId: "class-a",
      labId: "lab-a",
      studentId: student.id,
      submissionId: "submission-a",
      publishedAt: due,
      deductions: [{ constraint: "first" }],
    });
    const from = "2026-12-07T18:00:00+07:00";
    const to = "2026-12-15T00:00:00.000Z";
    expect(calendar.execute(student, from, to).items).toMatchObject([
      {
        kind: "lab-deadline",
        classId: "class-a",
        dueAt: due,
        title: "Lab lab-a",
      },
      {
        kind: "appeal-deadline",
        classId: "class-a",
        dueAt: appealDue,
        submissionId: "submission-a",
      },
    ]);
    expect(calendar.execute(student, from, to, "class-b")).toEqual({
      items: [],
    });
    expect(
      calendar.execute({ role: "ta", id: "ta-a" }, from, to, "class-b").items,
    ).toMatchObject([{ kind: "lab-deadline", classId: "class-b" }]);
    expect(() => calendar.execute(student, to, from)).toThrow(
      expect.objectContaining({ code: "invalid-notification-query" }),
    );
  });

  it("bounds outbox ticks and paginates equal-time notification rows without duplicates", () => {
    seedLab("lab-a", "class-a", due, clock.toISOString());
    for (let index = 0; index < 27; index++)
      seedEvent(`event-${index}`, "lab.published", "lab-a");
    expect(delivery.execute().events).toBe(25);
    expect(delivery.execute().events).toBe(2);
    expect(delivery.execute().events).toBe(0);
    const first = inbox.list(student);
    expect(first.items).toHaveLength(25);
    expect(first.unreadCount).toBe(27);
    expect(first.nextCursor).toMatch(/\|/);
    const second = inbox.list(student, first.nextCursor);
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    expect(
      new Set([...first.items, ...second.items].map(({ id }) => id)).size,
    ).toBe(27);
  });

  it("exposes the scoped inbox and calendar on the live Nest routes", async () => {
    seedLab("lab-a", "class-a", due, clock.toISOString());
    seedEvent("event-a", "lab.published", "lab-a");
    const app = await NestFactory.create<NestExpressApplication>(
      NotificationsModule.register(
        repository,
        () => clock,
        () => {
          delivery.execute();
        },
      ),
      new ExpressAdapter(),
      { logger: false, bodyParser: false },
    );
    try {
      configureHttpServer(app, { authorizeLabCreation: () => undefined });
      await app.listen(0, "127.0.0.1");
      const base = await app.getUrl();
      const headers = { authorization: "Bearer student:student-a" };
      const denied = await fetch(`${base}/me/notifications`);
      expect(denied.status).toBe(401);
      await denied.text();
      const unread = await fetch(`${base}/me/notifications?unread=true`, {
        headers,
      });
      expect(unread.status).toBe(200);
      expect(unread.headers.get("cache-control")).toBe("no-store");
      const data: unknown = await unread.json();
      expect(data).toMatchObject({
        items: [{ kind: "lab.published" }],
        unreadCount: 1,
      });
      const [notification] = inbox.list(student).items;
      if (!notification) throw new Error("Expected a delivered notification");
      const marked = await fetch(
        `${base}/me/notifications/${notification.id}/read`,
        { headers, method: "PUT" },
      );
      expect(marked.status).toBe(200);
      expect(await marked.json()).toMatchObject({
        id: notification.id,
        readAt: clock.toISOString(),
      });
      const schedule = await fetch(
        `${base}/me/calendar?from=2026-12-06&to=2026-12-08&classId=class-a`,
        { headers },
      );
      expect(schedule.status).toBe(200);
      expect(await schedule.json()).toMatchObject({
        items: [{ kind: "lab-deadline", classId: "class-a", dueAt: due }],
      });
    } finally {
      await app.close();
    }
  });

  it("delivers real publish and appeal events once through the running API after restart", async () => {
    const path = join(workspace, "notification-journey.sqlite");
    const store = new SqliteLabRepository(path);
    const queue = new SqliteSubmissionQueue(path);
    const needRule = {
      id: "algorithm",
      text: "Use the required algorithm.",
      deduction: 3,
    };
    store.seedLab({
      id: "lab-a",
      classId: "class-a",
      title: "Synthetic lab",
      deadline: new Date(0),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
      constraints: [needRule],
    });
    store.assignTaToClass("ta-a", "class-a");
    store.enrollStudent(student.id, "class-a");
    const source = "int main(){}";
    const { id: submissionId } = queue.enqueue(
      "lab-a",
      student.id,
      "request-a",
      source,
      [],
      [needRule],
    );
    const claim = queue.claim(clock.getTime(), 60_000);
    if (!claim) throw new Error("Expected a queued submission");
    queue.complete(claim, { verdict: "AC", tests: [] }, [
      {
        constraint: needRule.id,
        method: "model",
        verdict: "violation",
        evidence: [{ line: 1, text: source }],
      },
    ]);
    const studentHeaders = { authorization: "Bearer student:student-a" };
    const taHeaders = { authorization: "Bearer ta:ta-a" };
    const start = () =>
      buildApp({
        store,
        queue,
        reviews: queue.reviews,
        classDatabasePath: path,
        now: () => clock,
      });
    let app = start();
    try {
      const reviewed = await app.inject({
        url: `/labs/lab-a/reviews/${submissionId}/${needRule.id}`,
        method: "PUT",
        headers: taHeaders,
        payload: {
          decision: "confirm",
          lines: [1],
          reason: "Required algorithm absent.",
        },
      });
      expect(reviewed.statusCode).toBe(200);
      const published = await app.inject({
        url: "/labs/lab-a/publish",
        method: "POST",
        headers: taHeaders,
      });
      expect(published.statusCode, published.body).toBe(200);
      const before = await app.inject({
        url: "/me/notifications",
        headers: studentHeaders,
      });
      expect(before.json<unknown>()).toMatchObject({
        items: [{ kind: "lab.published", target: { labId: "lab-a" } }],
      });
      const appeal = await app.inject({
        url: `/submissions/${submissionId}/deductions/${needRule.id}/appeals`,
        method: "POST",
        headers: studentHeaders,
        payload: { reason: "The deduction should be removed." },
      });
      expect(appeal.statusCode, appeal.body).toBe(201);
      const { id: appealId } = appeal.json<{ id: string }>();
      const resolved = await app.inject({
        url: `/appeals/${appealId}/decision`,
        method: "PUT",
        headers: taHeaders,
        payload: {
          decision: "accepted",
          reason: "Deduction removed after review.",
          expectedVersion: 1,
        },
      });
      expect(resolved.statusCode, resolved.body).toBe(200);
      await app.close();
      app = start();
      const after = await app.inject({
        url: "/me/notifications",
        headers: studentHeaders,
      });
      const repeated = await app.inject({
        url: "/me/notifications",
        headers: studentHeaders,
      });
      const projection = after.json<{
        items: { kind: string; target: unknown }[];
        unreadCount: number;
      }>();
      expect(projection.unreadCount).toBe(2);
      expect(projection.items.map((item) => item.kind).sort()).toEqual([
        "appeal.resolved",
        "lab.published",
      ]);
      expect(
        projection.items.find((item) => item.kind === "appeal.resolved")
          ?.target,
      ).toMatchObject({ appealId, kind: "appeal", submissionId });
      expect(repeated.json<unknown>()).toEqual(projection);
      const status = await app.inject({
        url: `/submissions/${submissionId}`,
        headers: studentHeaders,
      });
      expect(status.statusCode).toBe(200);
      expect(status.json()).toMatchObject({
        id: submissionId,
        status: "judged",
        result: { verdict: "AC" },
      });
      const gradesAfter = await app.inject({
        url: "/me/grades",
        headers: studentHeaders,
      });
      expect(gradesAfter.statusCode).toBe(200);
      expect(gradesAfter.json()).toMatchObject({
        items: [
          {
            submissionId,
            score: 10,
            revision: 2,
            appeals: { [needRule.id]: appealId },
            history: [
              { revision: 1, score: 7 },
              { revision: 2, score: 10 },
            ],
          },
        ],
      });
    } finally {
      await app.close();
      queue.close();
      store.close();
    }
  });
});
