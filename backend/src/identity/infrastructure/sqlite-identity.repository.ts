import { DatabaseSync } from "node:sqlite";

import type { IdentityRepository } from "../application/identity.port.js";
import type {
  Account,
  CredentialAccount,
  Page,
  SessionProfile,
} from "../domain/account.model.js";

type AccountRow = Omit<CredentialAccount, "active" | "activated"> & {
  active: 0 | 1;
  activated: 0 | 1;
};

const accountColumns = `id, username, display_name AS displayName, role, active,
  password_hash IS NOT NULL AS activated, password_hash AS passwordHash, version`;

function publicAccount(row: AccountRow): Account {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    active: Boolean(row.active),
    activated: Boolean(row.activated),
  };
}

export class SqliteIdentityRepository implements IdentityRepository {
  private readonly database: DatabaseSync;

  constructor(filename: string) {
    this.database = new DatabaseSync(filename);
    this.database.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY NOT NULL,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('student', 'ta', 'admin')),
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
        version INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        activation_digest TEXT UNIQUE,
        activation_expires_at INTEGER
      ) STRICT;
      CREATE TABLE IF NOT EXISTS account_legacy_identities (
        account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id),
        legacy_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student', 'ta')),
        UNIQUE(legacy_id, role)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS account_sessions (
        digest TEXT PRIMARY KEY NOT NULL,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS account_sessions_account ON account_sessions(account_id);
      CREATE INDEX IF NOT EXISTS account_sessions_expires ON account_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS account_audit (
        id INTEGER PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        occurred_at INTEGER NOT NULL,
        changes TEXT
      ) STRICT;
    `);
  }

  close() {
    this.database.close();
  }

  create(
    account: Account,
    digest: string,
    expiresAt: number,
    actor: string,
    now: number,
  ): boolean {
    return this.atomic(() => {
      const inserted = this.database
        .prepare(
          `
        INSERT INTO accounts(id, username, display_name, role, activation_digest, activation_expires_at)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING
      `,
        )
        .run(
          account.id,
          account.username,
          account.displayName,
          account.role,
          digest,
          expiresAt,
        );
      if (inserted.changes === 0) return false;
      this.audit(account.id, actor, "created", now, { role: account.role });
      return true;
    });
  }

  getByUsername(username: string): CredentialAccount | undefined {
    const row = this.database
      .prepare(`SELECT ${accountColumns} FROM accounts WHERE username = ?`)
      .get(username) as AccountRow | undefined;
    return (
      row && {
        ...publicAccount(row),
        passwordHash: row.passwordHash,
        version: row.version,
      }
    );
  }

  getAccount(id: string): Account | undefined {
    const row = this.database
      .prepare(`SELECT ${accountColumns} FROM accounts WHERE id = ?`)
      .get(id) as AccountRow | undefined;
    return row && publicAccount(row);
  }

  studentAliases(studentId: string): string[] {
    const student = this.database
      .prepare(
        `
      SELECT username, display_name AS displayName FROM accounts
      WHERE role = 'student' AND (id = ? OR id = (
        SELECT account_id FROM account_legacy_identities WHERE role = 'student' AND legacy_id = ?
      ))
    `,
      )
      .get(studentId, studentId) as
      | { username: string; displayName: string }
      | undefined;
    return student ? [student.username, student.displayName] : [];
  }

  listAccounts(cursor: string): Page<Account> {
    const rows = this.database
      .prepare(
        `
      SELECT ${accountColumns} FROM accounts WHERE username > ? ORDER BY username LIMIT 26
    `,
      )
      .all(cursor) as unknown as AccountRow[];
    const items = rows.slice(0, 25).map(publicAccount);
    return {
      items,
      nextCursor: rows.length > 25 ? (items.at(-1)?.username ?? null) : null,
    };
  }

  activate(digest: string, hash: string, now: number): boolean {
    return this.atomic(() => {
      const activated = this.database
        .prepare(
          `
        UPDATE accounts
        SET password_hash = ?, activation_digest = NULL, activation_expires_at = NULL, version = version + 1
        WHERE activation_digest = ? AND activation_expires_at > ? AND active = 1
        RETURNING id
      `,
        )
        .get(hash, digest, now) as { id: string } | undefined;
      if (!activated) return false;
      this.audit(activated.id, activated.id, "activated", now, null);
      return true;
    });
  }

  openSession(
    account: CredentialAccount,
    digest: string,
    expiry: number,
    now: number,
  ): boolean {
    return this.atomic(() => {
      this.database
        .prepare("DELETE FROM account_sessions WHERE expires_at <= ?")
        .run(now);
      return (
        this.database
          .prepare(
            `
        INSERT INTO account_sessions(digest, account_id, expires_at)
        SELECT ?, id, ? FROM accounts WHERE id = ? AND active = 1 AND version = ?
      `,
          )
          .run(digest, expiry, account.id, account.version).changes === 1
      );
    });
  }

  getSession(digest: string, now: number): SessionProfile | undefined {
    const row = this.database
      .prepare(
        `
      SELECT id, display_name AS displayName, role, expires_at AS expiresAt
      FROM account_sessions JOIN accounts ON accounts.id = account_id
      WHERE digest = ? AND expires_at > ? AND active = 1
    `,
      )
      .get(digest, now) as
      | (Omit<SessionProfile, "expiresAt"> & { expiresAt: number })
      | undefined;
    return row && { ...row, expiresAt: new Date(row.expiresAt).toISOString() };
  }

  principal(profile: SessionProfile) {
    const alias = this.database
      .prepare(
        "SELECT legacy_id AS id FROM account_legacy_identities WHERE account_id = ? AND role = ?",
      )
      .get(profile.id, profile.role) as { id: string } | undefined;
    return { id: alias?.id ?? profile.id, role: profile.role };
  }

  linkLegacy(
    id: string,
    legacyId: string,
    actor: string,
    now: number,
  ): "linked" | "missing" | "conflict" {
    return this.atomic(() => {
      const account = this.getAccount(id);
      const membership = this.database
        .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'lab_class_members'")
        .get();
      if (
        !account ||
        account.role === "admin" ||
        !membership ||
        !this.database
          .prepare(
            "SELECT 1 FROM lab_class_members WHERE user_id = ? AND role = ?",
          )
          .get(legacyId, account.role)
      )
        return "missing";
      const existing = this.database
        .prepare(
          "SELECT account_id, legacy_id, role FROM account_legacy_identities WHERE account_id = ? OR (legacy_id = ? AND role = ?)",
        )
        .all(id, legacyId, account.role) as unknown as {
        account_id: string;
        legacy_id: string;
        role: string;
      }[];
      if (
        existing.some(
          (row) =>
            row.account_id === id &&
            row.legacy_id === legacyId &&
            row.role === account.role,
        )
      )
        return "linked";
      if (
        existing.length > 0 ||
        this.database
          .prepare(
            "SELECT 1 FROM lab_class_members WHERE user_id = ? AND role = ?",
          )
          .get(id, account.role)
      )
        return "conflict";
      this.database
        .prepare("INSERT INTO account_legacy_identities VALUES (?, ?, ?)")
        .run(id, legacyId, account.role);
      this.database
        .prepare("UPDATE accounts SET version = version + 1 WHERE id = ?")
        .run(id);
      this.database
        .prepare("DELETE FROM account_sessions WHERE account_id = ?")
        .run(id);
      this.audit(id, actor, "legacy_linked", now, {
        legacyId,
        role: account.role,
      });
      return "linked";
    });
  }

  endSession(digest: string): void {
    this.database
      .prepare("DELETE FROM account_sessions WHERE digest = ?")
      .run(digest);
  }

  changeAccount(
    id: string,
    patch: Pick<Account, "active" | "role">,
    actor: string,
    now: number,
  ): Account | undefined {
    return this.atomic(() => {
      const before = this.getAccount(id);
      if (
        !before ||
        (before.active === patch.active && before.role === patch.role)
      )
        return before;
      this.database
        .prepare(
          "UPDATE accounts SET role = ?, active = ?, version = version + 1 WHERE id = ?",
        )
        .run(patch.role, Number(patch.active), id);
      this.database
        .prepare("DELETE FROM account_sessions WHERE account_id = ?")
        .run(id);
      this.audit(id, actor, "changed", now, {
        before: { role: before.role, active: before.active },
        after: patch,
      });
      return { ...before, ...patch };
    });
  }

  revokeSessions(id: string, actor: string, now: number): boolean {
    return this.atomic(() => {
      if (!this.getAccount(id)) return false;
      this.database
        .prepare("UPDATE accounts SET version = version + 1 WHERE id = ?")
        .run(id);
      this.database
        .prepare("DELETE FROM account_sessions WHERE account_id = ?")
        .run(id);
      this.audit(id, actor, "sessions_revoked", now, null);
      return true;
    });
  }

  private audit(
    id: string,
    actor: string,
    action: string,
    now: number,
    changes: object | null,
  ) {
    this.database
      .prepare(
        `
      INSERT INTO account_audit(account_id, actor_id, action, occurred_at, changes)
      VALUES (?, ?, ?, ?, ?)
    `,
      )
      .run(id, actor, action, now, changes ? JSON.stringify(changes) : null);
  }

  private atomic<T>(write: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}
