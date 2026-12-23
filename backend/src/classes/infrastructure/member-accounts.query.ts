import type { DatabaseSync } from "node:sqlite";

// Class members may be accounts, linked PA#3 identities or plain IDs, and the
// account tables are absent when the API runs without account sign-in.
export function memberAccounts(database: DatabaseSync) {
  const hasTable = (name: string) =>
    database.prepare("SELECT 1 FROM sqlite_schema WHERE name = ?").get(name) !==
    undefined;
  if (!hasTable("accounts"))
    return { username: "NULL", displayName: "m.user_id", joins: "" };
  return {
    username: "a.username",
    displayName: "COALESCE(a.display_name, m.user_id)",
    joins: hasTable("account_legacy_identities")
      ? "LEFT JOIN account_legacy_identities alias ON alias.legacy_id = m.user_id AND alias.role = m.role LEFT JOIN accounts a ON a.id = COALESCE(alias.account_id, m.user_id) AND a.role = m.role"
      : "LEFT JOIN accounts a ON a.id = m.user_id AND a.role = m.role",
  };
}
