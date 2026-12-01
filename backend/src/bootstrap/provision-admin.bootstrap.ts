import { AccountManagementService } from "../identity/application/account-management.service.js";
import { nodeIdentityCrypto } from "../identity/infrastructure/node-identity-crypto.js";
import { SqliteIdentityRepository } from "../identity/infrastructure/sqlite-identity.repository.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { judgeDatabasePath } from "./judge-database.configuration.js";

const [, , username, displayName] = process.argv;
if (!username || !displayName) {
  console.error("Usage: npm run provision:admin -- <username> <display name>");
  process.exitCode = 1;
} else {
  process.umask(0o077);
  mkdirSync(dirname(judgeDatabasePath), { recursive: true, mode: 0o700 });
  const accounts = new SqliteIdentityRepository(judgeDatabasePath);
  try {
    const service = new AccountManagementService(
      accounts,
      nodeIdentityCrypto,
      () => new Date(),
    );
    const { activationCode, expiresAt } = service.create(
      { id: "local-administrator", role: "admin" },
      { username, displayName, role: "admin" },
    );
    console.log(
      "One-time activation code (expires " + expiresAt + "): " + activationCode,
    );
  } finally {
    accounts.close();
  }
}
