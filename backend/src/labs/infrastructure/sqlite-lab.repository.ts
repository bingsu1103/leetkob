import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { LabRepository } from "../application/lab-repository.port.js";
import { publishLab } from "../domain/lab-lifecycle.policy.js";
import type { Lab, NewLab } from "../domain/lab.model.js";

interface StoredLab extends Omit<Lab, "deadline" | "publishedAt"> {
  deadline: string;
  publishedAt: string | null;
}

export class SqliteLabRepository implements LabRepository {
  private readonly db: DatabaseSync;

  constructor(filename: string) {
    if (filename !== ":memory:") {
      mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(filename);
    try {
      this.db.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS labs (
          id TEXT PRIMARY KEY NOT NULL,
          record TEXT NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS lab_class_members (
          class_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('ta', 'student')),
          PRIMARY KEY (class_id, user_id, role)
        ) STRICT;
      `);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  create(definition: NewLab): Lab {
    const lab = { ...definition, id: randomUUID() };
    this.db
      .prepare("INSERT INTO labs(id, record) VALUES(?, ?)")
      .run(lab.id, JSON.stringify(lab));
    return lab;
  }

  seedLab(lab: Lab): void {
    this.db
      .prepare(
        "INSERT INTO labs(id, record) VALUES(?, ?) ON CONFLICT DO NOTHING",
      )
      .run(lab.id, JSON.stringify(lab));
  }

  findLab(labId: string): Lab | undefined {
    const row = this.db
      .prepare("SELECT record FROM labs WHERE id = ?")
      .get(labId) as { record: string } | undefined;
    if (!row) return undefined;
    const lab = JSON.parse(row.record) as StoredLab;
    return {
      ...lab,
      deadline: new Date(lab.deadline),
      publishedAt: lab.publishedAt === null ? null : new Date(lab.publishedAt),
    };
  }

  private addMember(userId: string, classId: string, role: "ta" | "student") {
    this.db
      .prepare(
        `
      INSERT INTO lab_class_members(class_id, user_id, role)
      VALUES(?, ?, ?) ON CONFLICT DO NOTHING
    `,
      )
      .run(classId, userId, role);
  }

  private isMember(userId: string, classId: string, role: "ta" | "student") {
    return (
      this.db
        .prepare(
          `
      SELECT 1 FROM lab_class_members
      WHERE class_id = ? AND user_id = ? AND role = ?
    `,
        )
        .get(classId, userId, role) !== undefined
    );
  }

  assignTaToClass(taId: string, classId: string): void {
    this.addMember(taId, classId, "ta");
  }

  enrollStudent(studentId: string, classId: string): void {
    this.addMember(studentId, classId, "student");
  }

  isTaAssigned(taId: string, classId: string): boolean {
    return this.isMember(taId, classId, "ta");
  }

  isStudentEnrolled(studentId: string, classId: string): boolean {
    return this.isMember(studentId, classId, "student");
  }

  publish(labId: string, taId: string, now: Date) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const lab = this.findLab(labId);
      if (!lab) throw new Error("Cannot publish a lab that was removed");
      const firstAttempt = lab.publishedAt === null;
      const outcome = publishLab(lab, taId, now);
      if (firstAttempt && outcome.status === "published") {
        this.db
          .prepare("UPDATE labs SET record = ? WHERE id = ?")
          .run(JSON.stringify(lab), labId);
      }
      this.db.exec("COMMIT");
      return outcome;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
