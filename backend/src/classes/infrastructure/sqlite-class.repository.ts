import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { ClassRepository } from "../application/class-repository.port.js";
import type {
  ClassStatus,
  ClassSummary,
  Member,
  MemberRole,
  RosterRow,
  RosterResult,
  Term,
} from "../domain/class.model.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import { ApplicationError } from "../../shared/application/application.error.js";

function page<T>(rows: T[], key: (row: T) => string) {
  const items = rows.slice(0, 25);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > 25 && last ? key(last) : null };
}

export class SqliteClassRepository implements ClassRepository {
  constructor(private readonly database: DatabaseSync) {}

  term(id: string): Term | undefined {
    return this.database
      .prepare("SELECT id, name, status FROM classroom_terms WHERE id = ?")
      .get(id) as Term | undefined;
  }

  listTerms(cursor: string) {
    const rows = this.database
      .prepare(
        "SELECT id, name, status FROM classroom_terms WHERE id > ? ORDER BY id LIMIT 26",
      )
      .all(cursor) as unknown as Term[];
    return page(rows, (row) => row.id);
  }

  createTerm(name: string, by: string, now: Date): Term {
    return this.atomic(() => {
      const id = randomUUID();
      this.database
        .prepare("INSERT INTO classroom_terms VALUES (?, ?, 'active')")
        .run(id, name);
      this.audit(id, by, "term_created", now, { name });
      return { id, name, status: "active" };
    });
  }

  updateTerm(
    id: string,
    name: string,
    status: ClassStatus,
    by: string,
    now: Date,
  ): Term {
    return this.atomic(() => {
      if (status === "archived") {
        this.requireClosed("term", id, now);
        this.database
          .prepare(
            "UPDATE classroom_classes SET status = 'archived' WHERE term_id = ?",
          )
          .run(id);
      }
      this.database
        .prepare("UPDATE classroom_terms SET name = ?, status = ? WHERE id = ?")
        .run(name, status, id);
      this.audit(id, by, "term_updated", now, { name, status });
      return { id, name, status };
    });
  }

  readClass(id: string): ClassSummary | undefined {
    return this.database
      .prepare(
        "SELECT id, term_id AS termId, name, status FROM classroom_classes WHERE id = ?",
      )
      .get(id) as ClassSummary | undefined;
  }

  listClasses(
    user: AuthenticatedUser,
    termId: string | undefined,
    cursor: string,
  ) {
    const rows = this.database
      .prepare(
        `
      SELECT c.id, c.term_id AS termId, c.name, c.status
      FROM classroom_classes c
      WHERE c.id > ? AND (? IS NULL OR c.term_id = ?) AND (
        ? = 'admin' OR EXISTS (SELECT 1 FROM lab_class_members m WHERE m.class_id = c.id AND m.user_id = ? AND m.role = ?)
      )
      ORDER BY c.id LIMIT 26
    `,
      )
      .all(
        cursor,
        termId ?? null,
        termId ?? null,
        user.role,
        user.id,
        user.role,
      ) as unknown as ClassSummary[];
    return page(rows, (row) => row.id);
  }

  createClass(
    termId: string,
    name: string,
    by: string,
    now: Date,
  ): ClassSummary {
    return this.atomic(() => {
      if (this.term(termId)?.status !== "active")
        throw new ApplicationError("class-archived");
      const id = randomUUID();
      this.database
        .prepare("INSERT INTO classroom_classes VALUES (?, ?, ?, 'active')")
        .run(id, termId, name);
      this.audit(id, by, "class_created", now, { termId, name });
      return { id, termId, name, status: "active" };
    });
  }

  updateClass(
    id: string,
    name: string,
    status: ClassStatus,
    by: string,
    now: Date,
  ): ClassSummary {
    return this.atomic(() => {
      const before = this.readClass(id);
      if (!before) throw new ApplicationError("ta-class-not-found");
      if (status === "active" && this.term(before.termId)?.status !== "active")
        throw new ApplicationError("class-archived");
      if (status === "archived") this.requireClosed("class", id, now);
      this.database
        .prepare(
          "UPDATE classroom_classes SET name = ?, status = ? WHERE id = ?",
        )
        .run(name, status, id);
      this.audit(id, by, "class_updated", now, { name, status });
      return { ...before, name, status };
    });
  }

  isMember(id: string, userId: string, role: MemberRole): boolean {
    return (
      this.database
        .prepare(
          "SELECT 1 FROM lab_class_members WHERE class_id = ? AND user_id = ? AND role = ?",
        )
        .get(id, userId, role) !== undefined
    );
  }

  members(id: string, cursor: string) {
    const accounts = this.database
      .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'accounts'")
      .get();
    const aliases =
      accounts &&
      this.database
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name = 'account_legacy_identities'",
        )
        .get();
    const extra = accounts
      ? "a.username, COALESCE(a.display_name, m.user_id) AS displayName"
      : "NULL AS username, m.user_id AS displayName";
    const joins = !accounts
      ? ""
      : aliases
        ? "LEFT JOIN account_legacy_identities alias ON alias.legacy_id = m.user_id AND alias.role = m.role LEFT JOIN accounts a ON a.id = COALESCE(alias.account_id, m.user_id) AND a.role = m.role"
        : "LEFT JOIN accounts a ON a.id = m.user_id AND a.role = m.role";
    const rows = this.database
      .prepare(
        `
      SELECT m.user_id AS id, ${extra}, m.role
      FROM lab_class_members m ${joins}
      WHERE m.class_id = ? AND (m.user_id || ':' || m.role) > ?
      ORDER BY (m.user_id || ':' || m.role) LIMIT 26
    `,
      )
      .all(id, cursor) as unknown as Member[];
    return page(rows, (row) => row.id + ":" + row.role);
  }

  setMember(
    id: string,
    accountId: string,
    role: MemberRole,
    present: boolean,
    by: AuthenticatedUser,
    now: Date,
  ) {
    this.atomic(() => {
      this.requireActive(id);
      if (role === "student") this.requireStaff(id, by);
      const account = this.database
        .prepare(
          `
          SELECT COALESCE(alias.legacy_id, a.id) AS id, a.active
          FROM accounts a LEFT JOIN account_legacy_identities alias ON alias.account_id = a.id AND alias.role = a.role
          WHERE a.id = ? AND a.role = ?
        `,
        )
        .get(accountId, role) as { id: string; active: number } | undefined;
      if (present && !account?.active)
        throw new ApplicationError("account-not-found");
      this.writeMember(id, account?.id ?? accountId, role, present, by.id, now);
    });
  }

  previewRoster(
    id: string,
    entries: readonly { line: number; username: string }[],
    by: AuthenticatedUser,
    now: Date,
  ) {
    return this.atomic(() => {
      this.requireActive(id);
      this.requireStaff(id, by);
      const previewId = randomUUID();
      this.database
        .prepare("DELETE FROM roster_previews WHERE expires_at <= ?")
        .run(now.getTime());
      this.database
        .prepare(
          "INSERT INTO roster_previews(id, class_id, by_id, entries, expires_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          previewId,
          id,
          by.id,
          JSON.stringify(entries),
          now.getTime() + 30 * 60_000,
        );
      return {
        previewId,
        rows: this.rosterRows(id, entries).map(
          ({ line, username, status, blocking }) => ({
            line,
            username,
            status,
            blocking,
          }),
        ),
      };
    });
  }

  commitRoster(
    id: string,
    previewId: string,
    by: AuthenticatedUser,
    now: Date,
  ): RosterResult {
    return this.atomic(() => {
      this.requireActive(id);
      this.requireStaff(id, by);
      const row = this.database
        .prepare(
          "SELECT entries, result FROM roster_previews WHERE id = ? AND class_id = ? AND by_id = ? AND expires_at > ?",
        )
        .get(previewId, id, by.id, now.getTime()) as
        | { entries: string; result: string | null }
        | undefined;
      if (!row) throw new ApplicationError("roster-not-found");
      if (row.result) return JSON.parse(row.result) as RosterResult;
      const rows = this.rosterRows(
        id,
        JSON.parse(row.entries) as { line: number; username: string }[],
      );
      if (rows.some((item) => item.blocking))
        throw new ApplicationError("roster-conflict");
      let inserted = 0;
      for (const item of rows) {
        if (
          item.status === "ready" &&
          item.accountId &&
          this.writeMember(id, item.accountId, "student", true, by.id, now)
        )
          inserted += 1;
      }
      const result = { inserted, skipped: rows.length - inserted };
      this.database
        .prepare("UPDATE roster_previews SET result = ? WHERE id = ?")
        .run(JSON.stringify(result), previewId);
      return result;
    });
  }

  private writeMember(
    id: string,
    accountId: string,
    role: MemberRole,
    present: boolean,
    by: string,
    now: Date,
  ): boolean {
    const sql = present
      ? "INSERT INTO lab_class_members(class_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
      : "DELETE FROM lab_class_members WHERE class_id = ? AND user_id = ? AND role = ?";
    if (this.database.prepare(sql).run(id, accountId, role).changes === 0)
      return false;
    this.audit(id, by, present ? "member_added" : "member_removed", now, {
      accountId,
      role,
    });
    return true;
  }

  private rosterRows(
    id: string,
    entries: readonly { line: number; username: string }[],
  ): (RosterRow & { accountId?: string })[] {
    const known = new Set<string>();
    const lookup = this.database.prepare(
      `SELECT COALESCE(alias.legacy_id, a.id) AS id FROM accounts a
       LEFT JOIN account_legacy_identities alias ON alias.account_id = a.id AND alias.role = a.role
       WHERE username = ? AND a.role = 'student' AND active = 1`,
    );
    return entries.map(({ line, username }) => {
      if (!/^[a-z0-9][a-z0-9._@-]{2,63}$/.test(username))
        return { line, username, status: "invalid", blocking: true };
      if (known.has(username))
        return { line, username, status: "duplicate", blocking: true };
      known.add(username);
      const account = lookup.get(username) as { id: string } | undefined;
      if (!account)
        return { line, username, status: "unknown-account", blocking: true };
      if (this.isMember(id, account.id, "student"))
        return { line, username, status: "duplicate", blocking: false };
      return {
        line,
        username,
        status: "ready",
        blocking: false,
        accountId: account.id,
      };
    });
  }

  private requireStaff(id: string, by: AuthenticatedUser) {
    if (
      by.role === "admin" ||
      (by.role === "ta" && this.isMember(id, by.id, "ta"))
    )
      return;
    throw new ApplicationError("ta-class-not-found");
  }

  private requireActive(id: string) {
    if (this.readClass(id)?.status !== "active")
      throw new ApplicationError("class-archived");
  }

  private requireClosed(level: "term" | "class", id: string, now: Date) {
    const earliest = new Date(
      now.getTime() - 7 * 24 * 60 * 60_000,
    ).toISOString();
    const predicate = level === "term" ? "c.term_id = ?" : "c.id = ?";
    const pending = this.database
      .prepare(
        `
      SELECT 1 FROM labs l JOIN classroom_classes c ON c.id = l.class_id
      WHERE ${predicate} AND (json_extract(l.record, '$.publishedAt') IS NULL OR json_extract(l.record, '$.publishedAt') > ?) LIMIT 1
    `,
      )
      .get(id, earliest);
    if (pending) throw new ApplicationError("class-archive-pending");
    const hasAppeals = this.database
      .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'appeals'")
      .get();
    if (
      hasAppeals &&
      this.database
        .prepare(
          `
      SELECT 1 FROM appeals a JOIN classroom_classes c ON c.id = a.class_id
      WHERE ${predicate} AND a.state = 'pending' LIMIT 1
    `,
        )
        .get(id)
    )
      throw new ApplicationError("class-archive-pending");
  }

  private audit(
    id: string,
    by: string,
    action: string,
    now: Date,
    details: object,
  ) {
    this.database
      .prepare(
        "INSERT INTO classroom_audit(resource_id, actor, action, occurred_at, details) VALUES (?, ?, ?, ?, ?)",
      )
      .run(id, by, action, now.toISOString(), JSON.stringify(details));
  }

  private atomic<T>(operation: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}
