import type { DatabaseSync } from "node:sqlite";

const MINUTE_MS = 60_000;
const RETENTION_MS = 14 * 24 * 60 * MINUTE_MS;

interface RequestCount {
  minute: number;
  route: string;
  statusClass: number;
  total: number;
}

// shortcut: a crash loses counts since the last flush, upgrade when request
// rates must be exact rather than operational.
export class RequestMeter {
  private counts = new Map<string, RequestCount>();

  constructor(private readonly database: DatabaseSync) {}

  record(now: number, route: string, status: number): void {
    const minute = Math.floor(now / MINUTE_MS) * MINUTE_MS;
    const statusClass = Math.floor(status / 100);
    const key = `${minute}:${statusClass}:${route}`;
    const count = this.counts.get(key);
    if (count) count.total += 1;
    else this.counts.set(key, { minute, route, statusClass, total: 1 });
  }

  flush(): void {
    if (this.counts.size === 0) return;
    const pending = [...this.counts.values()];
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const add = this.database.prepare(`
        INSERT INTO operations_requests(minute, route, status_class, total) VALUES (?, ?, ?, ?)
        ON CONFLICT(minute, route, status_class) DO UPDATE SET total = total + excluded.total
      `);
      for (const { minute, route, statusClass, total } of pending)
        add.run(minute, route, statusClass, total);
      const newest = Math.max(...pending.map(({ minute }) => minute));
      this.database
        .prepare("DELETE FROM operations_requests WHERE minute < ?")
        .run(newest - RETENTION_MS);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
    this.counts.clear();
  }
}
