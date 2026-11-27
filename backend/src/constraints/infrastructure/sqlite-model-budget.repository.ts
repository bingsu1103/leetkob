import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class SqliteModelBudget {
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
        CREATE TABLE IF NOT EXISTS model_cost_reservations (
          id INTEGER PRIMARY KEY,
          lab_id TEXT NOT NULL,
          month TEXT NOT NULL,
          cost_micro_usd INTEGER NOT NULL CHECK (cost_micro_usd >= 0)
        ) STRICT;
        CREATE INDEX IF NOT EXISTS model_cost_by_lab
          ON model_cost_reservations (lab_id);
        CREATE INDEX IF NOT EXISTS model_cost_by_month
          ON model_cost_reservations (month);
      `);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  reserve(
    labId: string,
    month: string,
    cost: number,
    labCap: number,
    monthCap: number,
  ): number | bigint | undefined {
    // One write checks both balances and reserves the cost across all workers.
    const result = this.db
      .prepare(
        `
      INSERT INTO model_cost_reservations (lab_id, month, cost_micro_usd)
      SELECT ?, ?, ?
      WHERE COALESCE((
        SELECT SUM(cost_micro_usd) FROM model_cost_reservations WHERE lab_id = ?
      ), 0) <= ?
      AND COALESCE((
        SELECT SUM(cost_micro_usd) FROM model_cost_reservations WHERE month = ?
      ), 0) <= ?
    `,
      )
      .run(labId, month, cost, labId, labCap - cost, month, monthCap - cost);
    return result.changes === 1 ? result.lastInsertRowid : undefined;
  }

  settle(id: number | bigint, cost: number): void {
    this.db
      .prepare(
        "UPDATE model_cost_reservations SET cost_micro_usd = ? WHERE id = ?",
      )
      .run(cost, id);
  }

  close(): void {
    this.db.close();
  }
}
