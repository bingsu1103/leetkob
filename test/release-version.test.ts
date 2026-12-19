import { expect, it } from "vitest";
import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import { buildApp } from "./helpers/app.js";

const sha = "abc12345".repeat(5);
it.each([
  [sha, sha],
  ["invalid", null],
  ["", null],
] as const)(
  "reports only a verified release hash for %s",
  async (revision, commit) => {
    const app = buildApp({ store: new InMemoryLabRepository([]), revision });
    try {
      const response = await app.inject({ url: "/version" });
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json()).toEqual({ commit });
    } finally {
      await app.close();
    }
  },
);
