import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  NotificationCursor,
  NotificationRepository,
} from "../application/notification-repository.port.js";
import { APPEAL_WINDOW_MS } from "../domain/notification.model.js";
import type {
  AppealGradeCandidate,
  CalendarMilestone,
  CalendarRange,
  Notification,
  NotificationKind,
  NotificationTarget,
} from "../domain/notification.model.js";

export type ReadAppealGradeCandidates = (
  database: DatabaseSync,
  // Bounds refer to the appeal deadline. Return candidates at both endpoints.
  filter: CalendarRange & { studentId?: string },
) => Iterable<AppealGradeCandidate>;

interface OutboxEvent {
  id: string;
  kind: "lab.published" | "appeal.resolved";
  occurred_at: string;
  subject_id: string;
  class_id: string;
  recipient_id: string | null;
}

interface NotificationRow {
  id: string;
  kind: NotificationKind;
  created_at: string;
  read_at: string | null;
  target: string;
}

export class SqliteNotificationRepository implements NotificationRepository {
  constructor(
    private readonly database: DatabaseSync,
    private readonly gradeCandidates?: ReadAppealGradeCandidates,
  ) {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS app_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        class_id TEXT NOT NULL,
        recipient_id TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS app_outbox_delivery_order ON app_outbox (occurred_at, id);
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY NOT NULL,
        recipient_id TEXT NOT NULL,
        source_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read_at TEXT,
        lab_id TEXT NOT NULL,
        due_at TEXT,
        target TEXT NOT NULL,
        UNIQUE (recipient_id, source_key)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS notifications_by_recipient ON notifications (recipient_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS notifications_reminder ON notifications (recipient_id, kind, lab_id, due_at);
      CREATE TABLE IF NOT EXISTS notification_outbox_deliveries (
        event_id TEXT PRIMARY KEY NOT NULL REFERENCES app_outbox(id),
        delivered_at TEXT NOT NULL
      ) STRICT;
    `);
  }

  deliver(now: string, reminderThrough: string) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const events = this.deliverEvents(now);
      const reminders = this.deliverReminders(now, reminderThrough);
      this.database.exec("COMMIT");
      return { events, reminders };
    } catch (error) {
      try {
        this.database.exec("ROLLBACK");
      } catch {
        // SQLite may already have aborted the transaction.
      }
      throw error;
    }
  }

  calendar(
    identity: AuthenticatedUser,
    range: CalendarRange,
  ): CalendarMilestone[] {
    const { from, to, classId } = range;
    const items = (
      this.database
        .prepare(
          `
      SELECT l.id AS labId, l.class_id AS classId,
        json_extract(l.record,'$.title') AS title, json_extract(l.record,'$.deadline') AS dueAt
      FROM labs l JOIN lab_class_members m ON l.class_id = m.class_id
      WHERE m.user_id = ? AND m.role = ? AND (? IS NULL OR l.class_id = ?)
        AND json_extract(l.record,'$.deadline') >= ? AND json_extract(l.record,'$.deadline') < ?
    `,
        )
        .all(
          identity.id,
          identity.role,
          classId ?? null,
          classId ?? null,
          from,
          to,
        ) as unknown as {
        labId: string;
        classId: string;
        title: string;
        dueAt: string;
      }[]
    ).map(
      (row): CalendarMilestone => ({
        ...row,
        id: `lab-deadline:${row.labId}`,
        kind: "lab-deadline",
      }),
    );

    if (identity.role === "student") {
      for (const { grade, dueAt, title } of this.appealableGrades({
        ...range,
        studentId: identity.id,
      })) {
        if (dueAt >= to) continue;
        const { labId, classId, submissionId } = grade;
        items.push({
          id: `appeal-deadline:${submissionId}`,
          kind: "appeal-deadline",
          dueAt,
          title,
          labId,
          classId,
          submissionId,
        });
      }
    }
    return items.sort(
      (a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id),
    );
  }

  list(
    identity: AuthenticatedUser,
    cursor: NotificationCursor | undefined,
    unread: boolean,
    limit: number,
  ) {
    const rows = this.database
      .prepare(
        `
      SELECT id, kind, created_at, read_at, target FROM notifications
      WHERE recipient_id = ? AND (? = 0 OR read_at IS NULL)
        AND (? IS NULL OR (created_at, id) < (?, ?))
      ORDER BY created_at DESC, id DESC LIMIT ?
    `,
      )
      .all(
        identity.id,
        Number(unread),
        cursor?.createdAt ?? null,
        cursor?.createdAt ?? null,
        cursor?.id ?? null,
        limit,
      ) as unknown as NotificationRow[];
    return rows.map((row) => this.project(identity, row));
  }

  unreadCount(recipientId: string) {
    const row = this.database
      .prepare(
        "SELECT count(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL",
      )
      .get(recipientId) as { count: number };
    return row.count;
  }

  markRead(identity: AuthenticatedUser, id: string, now: string) {
    const row = this.database
      .prepare(
        `
      UPDATE notifications SET read_at = COALESCE(read_at, ?)
      WHERE id = ? AND recipient_id = ? RETURNING id, kind, created_at, read_at, target
    `,
      )
      .get(now, id, identity.id) as NotificationRow | undefined;
    return row && this.project(identity, row);
  }

  private deliverEvents(now: string) {
    const events = this.database
      .prepare(
        `
      SELECT o.* FROM app_outbox o
      WHERE o.kind IN ('lab.published', 'appeal.resolved') AND o.occurred_at <= ?
        AND NOT EXISTS (SELECT 1 FROM notification_outbox_deliveries d WHERE d.event_id = o.id)
      ORDER BY o.occurred_at, o.id LIMIT 25
    `,
      )
      .all(now) as unknown as OutboxEvent[];
    const finish = this.database.prepare(
      "INSERT INTO notification_outbox_deliveries VALUES (?, ?)",
    );
    for (const event of events) {
      this.deliverEvent(event);
      finish.run(event.id, now);
    }
    return events.length;
  }

  private deliverEvent(event: OutboxEvent) {
    const {
      id,
      kind,
      occurred_at: createdAt,
      subject_id: subjectId,
      class_id: classId,
      recipient_id: recipientId,
    } = event;
    const key = JSON.stringify(["event", id]);
    if (kind === "lab.published") {
      const lab = this.lab(subjectId, classId);
      if (!lab?.publishedAt) return;
      const recipients = this.database
        .prepare(
          `
        SELECT user_id FROM lab_class_members
        WHERE class_id = ? AND role = 'student' AND (? IS NULL OR user_id = ?)
      `,
        )
        .iterate(classId, recipientId, recipientId);
      for (const recipient of recipients) {
        this.insert(String(recipient.user_id), key, kind, createdAt, {
          kind: "lab",
          classId,
          labId: subjectId,
        });
      }
      return;
    }
    if (!recipientId || !this.isStudent(recipientId, classId)) return;
    const target = this.appealTarget(subjectId, recipientId, classId);
    if (target) this.insert(recipientId, key, kind, createdAt, target);
  }

  private deliverReminders(now: string, through: string) {
    const candidates = this.database
      .prepare(
        `
      SELECT l.id AS lab_id, l.class_id, m.user_id, json_extract(l.record,'$.deadline') AS due_at
      FROM labs l JOIN lab_class_members m ON m.class_id = l.class_id AND m.role = 'student'
      WHERE json_extract(l.record,'$.publishedAt') IS NULL
        AND json_extract(l.record,'$.deadline') > ? AND json_extract(l.record,'$.deadline') <= ?
        AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.lab_id = l.id AND s.student_id = m.user_id)
        AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.kind = 'lab-deadline-reminder'
          AND n.recipient_id = m.user_id AND n.lab_id = l.id AND n.due_at = json_extract(l.record,'$.deadline'))
      ORDER BY due_at, l.id, m.user_id LIMIT 100
    `,
      )
      .all(now, through) as unknown as {
      lab_id: string;
      class_id: string;
      user_id: string;
      due_at: string;
    }[];
    let reminders = 0;
    for (const {
      lab_id: labId,
      class_id: classId,
      user_id: userId,
      due_at: dueAt,
    } of candidates) {
      reminders += this.remind(userId, "lab-deadline-reminder", now, dueAt, {
        kind: "lab",
        classId,
        labId,
      });
    }
    let appealReminders = 0;
    for (const { grade, dueAt } of this.appealableGrades({
      from: now,
      to: through,
    })) {
      if (dueAt <= now) continue;
      const { studentId, classId, labId, submissionId } = grade;
      appealReminders += this.remind(
        studentId,
        "appeal-deadline-reminder",
        now,
        dueAt,
        { kind: "grade", classId, labId, submissionId },
      );
      if (appealReminders === 100) break;
    }
    return reminders + appealReminders;
  }

  private *appealableGrades(range: CalendarRange & { studentId?: string }) {
    const grades = this.gradeCandidates?.(this.database, range);
    if (!grades) return;
    const filed = this.database.prepare(
      "SELECT constraint_id FROM appeals WHERE submission_id = ?",
    );
    for (const grade of grades) {
      const dueAt = new Date(
        Date.parse(grade.publishedAt) + APPEAL_WINDOW_MS,
      ).toISOString();
      if (
        dueAt < range.from ||
        dueAt > range.to ||
        (range.studentId && grade.studentId !== range.studentId) ||
        (range.classId && grade.classId !== range.classId) ||
        !this.isStudent(grade.studentId, grade.classId)
      )
        continue;
      const lab = this.lab(grade.labId, grade.classId);
      if (!lab?.publishedAt) continue;
      const appealed = new Set(
        filed.all(grade.submissionId).map((row) => row.constraint_id),
      );
      if (
        grade.deductions.some(
          (deduction) => !appealed.has(deduction.constraint),
        )
      )
        yield { grade, dueAt, title: lab.title };
    }
  }

  private remind(
    recipientId: string,
    kind: "lab-deadline-reminder" | "appeal-deadline-reminder",
    now: string,
    dueAt: string,
    target: NotificationTarget,
  ) {
    return this.insert(
      recipientId,
      JSON.stringify(["reminder", kind, target.labId, dueAt]),
      kind,
      now,
      target,
      dueAt,
    );
  }

  private insert(
    recipientId: string,
    key: string,
    kind: NotificationKind,
    createdAt: string,
    target: NotificationTarget,
    dueAt?: string,
  ) {
    const result = this.database
      .prepare(
        `
      INSERT INTO notifications (id, recipient_id, source_key, kind, created_at, lab_id, due_at, target)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(recipient_id, source_key) DO NOTHING
    `,
      )
      .run(
        randomUUID(),
        recipientId,
        key,
        kind,
        createdAt,
        target.labId,
        dueAt ?? null,
        JSON.stringify(target),
      );
    return Number(result.changes);
  }

  private lab(labId: string, classId: string) {
    return this.database
      .prepare(
        `
      SELECT json_extract(record,'$.title') AS title, json_extract(record,'$.publishedAt') AS publishedAt
      FROM labs WHERE id = ? AND class_id = ?
    `,
      )
      .get(labId, classId) as
      | { title: string; publishedAt: string | null }
      | undefined;
  }

  private isStudent(studentId: string, classId: string) {
    return Boolean(
      this.database
        .prepare(
          "SELECT 1 FROM lab_class_members WHERE user_id = ? AND class_id = ? AND role = 'student'",
        )
        .get(studentId, classId),
    );
  }

  private appealTarget(
    appealId: string,
    studentId: string,
    classId: string,
  ): NotificationTarget | undefined {
    const row = this.database
      .prepare(
        `
      SELECT submission_id AS submissionId, json_extract(record,'$.labId') AS labId FROM appeals
      WHERE id = ? AND student_id = ? AND class_id = ? AND state IN ('accepted', 'rejected')
    `,
      )
      .get(appealId, studentId, classId) as
      | { submissionId: string; labId: string }
      | undefined;
    return row && { kind: "appeal", appealId, classId, ...row };
  }

  private project(
    identity: AuthenticatedUser,
    row: NotificationRow,
  ): Notification {
    const target = JSON.parse(row.target) as NotificationTarget;
    return {
      id: row.id,
      kind: row.kind,
      createdAt: row.created_at,
      readAt: row.read_at,
      target: this.targetVisible(identity, target) ? target : null,
    };
  }

  private targetVisible(
    identity: AuthenticatedUser,
    target: NotificationTarget,
  ) {
    if (
      identity.role !== "student" ||
      !this.isStudent(identity.id, target.classId)
    )
      return false;
    const lab = this.lab(target.labId, target.classId);
    if (!lab) return false;
    if (target.kind === "lab") return true;
    if (target.kind === "appeal")
      return Boolean(
        this.appealTarget(target.appealId, identity.id, target.classId),
      );
    return Boolean(
      lab.publishedAt &&
        this.database
          .prepare(
            "SELECT 1 FROM submissions WHERE id = ? AND lab_id = ? AND student_id = ?",
          )
          .get(target.submissionId, target.labId, identity.id),
    );
  }
}
