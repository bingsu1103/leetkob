import type { DatabaseSync } from "node:sqlite";

export function migrateClasses(database: DatabaseSync): void {
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS classroom_terms (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('active','archived'))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS classroom_classes (
        id TEXT PRIMARY KEY NOT NULL, term_id TEXT NOT NULL REFERENCES classroom_terms(id),
        name TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','archived'))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS classroom_classes_term ON classroom_classes(term_id, id);
      CREATE INDEX IF NOT EXISTS lab_member_scope ON lab_class_members(user_id, role, class_id);
      CREATE TABLE IF NOT EXISTS classroom_audit (
        id INTEGER PRIMARY KEY, resource_id TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
        occurred_at TEXT NOT NULL, details TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS roster_previews (
        id TEXT PRIMARY KEY NOT NULL, class_id TEXT NOT NULL REFERENCES classroom_classes(id),
        by_id TEXT NOT NULL, entries TEXT NOT NULL, expires_at INTEGER NOT NULL, result TEXT
      ) STRICT;
      INSERT INTO classroom_terms(id, name, status)
      SELECT 'legacy-term', 'Đã nhập từ PA#3', 'active'
      WHERE EXISTS(SELECT 1 FROM labs) OR EXISTS(SELECT 1 FROM lab_class_members)
      ON CONFLICT(id) DO NOTHING;
      INSERT INTO classroom_classes(id, term_id, name, status)
      SELECT class_id, 'legacy-term', class_id, 'active'
      FROM (SELECT class_id FROM labs WHERE class_id IS NOT NULL UNION SELECT class_id FROM lab_class_members)
      WHERE true ON CONFLICT(id) DO NOTHING;
    `);
    const version = database.prepare("PRAGMA user_version").get() as
      | { user_version: number }
      | undefined;
    if (version?.user_version === 0) database.exec("PRAGMA user_version = 1");
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
