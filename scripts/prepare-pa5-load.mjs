import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  openSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

import { migrateClasses } from "../backend/src/bootstrap/sqlite-migrations.js";
import { ClassManagementService } from "../backend/src/classes/application/class-management.service.js";
import { SqliteClassRepository } from "../backend/src/classes/infrastructure/sqlite-class.repository.js";
import { AccountManagementService } from "../backend/src/identity/application/account-management.service.js";
import { nodeIdentityCrypto } from "../backend/src/identity/infrastructure/node-identity-crypto.js";
import { SqliteIdentityRepository } from "../backend/src/identity/infrastructure/sqlite-identity.repository.js";
import { parseLabDefinition } from "../backend/src/labs/domain/lab-definition.policy.js";
import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";

const {
  values: { db, out },
} = parseArgs({ options: { db: { type: "string" }, out: { type: "string" } } });
if (!db || !out || !isAbsolute(db) || !isAbsolute(out) || db === out)
  throw new Error("Provide distinct absolute paths with --db and --out");
for (let dir = realpathSync(dirname(out)); ; dir = dirname(dir)) {
  if (existsSync(join(dir, ".git")))
    throw new Error("Keep load input outside Git");
  if (dir === dirname(dir)) break;
}

const admin = { id: "pa5-load-operator", role: "admin" };
const now = () => new Date();

async function provision(labs, identities, database) {
  database.exec("PRAGMA busy_timeout = 5000");
  migrateClasses(database);
  const classes = new ClassManagementService(
    new SqliteClassRepository(database),
    now,
  );
  const accounts = new AccountManagementService(
    identities,
    nodeIdentityCrypto,
    now,
  );
  const run = randomUUID();
  const term = classes.createTerm(admin, { name: "PA5 " + run });
  const group = classes.createClass(admin, {
    termId: term.id,
    name: "Synthetic load " + run,
  });
  const students = [];
  for (let i = 1; i <= 80; i++) {
    const username = "pa5-" + run + "-" + i;
    const password = nodeIdentityCrypto.issue();
    const hash = await nodeIdentityCrypto.hashPassword(password);
    const { account, activationCode } = accounts.create(admin, {
      username,
      role: "student",
      displayName: "Synthetic student " + i,
    });
    if (
      !identities.activate(
        nodeIdentityCrypto.digest(activationCode),
        hash,
        Date.now(),
      )
    )
      throw new Error("Could not activate synthetic account");
    classes.changeMember(admin, group.id, account.id, "student", true);
    students.push({ username, password });
  }
  const definition = parseLabDefinition({
    title: "PA5 integer echo",
    statement: "Read one integer and print its value.",
    deadline: new Date(Date.now() + 180 * 86400000).toISOString(),
    tests: [{ input: "42\n", expectedOutput: "42\n" }],
    outputComparison: "ignore-trailing-whitespace",
    constraints: [
      { id: "no-sort", text: "Do not call `std::sort`.", deduction: 1 },
      {
        id: "echo",
        text: "Compute the result from the input without hardcoding the answer.",
        deduction: 1,
      },
    ],
  });
  if (!definition) throw new Error("Invalid load lab");
  const lab = labs.create({
    ...definition,
    classId: group.id,
    publishedAt: null,
    publishedBy: null,
    pendingReviewCount: 0,
  });
  return { labId: lab.id, students };
}

process.umask(0o077);
const file = openSync(out, "wx", 0o600);
let labs, identities, database;
try {
  labs = new SqliteLabRepository(db);
  identities = new SqliteIdentityRepository(db);
  database = new DatabaseSync(db);
  writeFileSync(
    file,
    JSON.stringify(await provision(labs, identities, database)),
  );
} catch (error) {
  unlinkSync(out);
  throw error;
} finally {
  closeSync(file);
  database?.close();
  identities?.close();
  labs?.close();
}
