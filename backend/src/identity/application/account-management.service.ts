import { ApplicationError } from "../../shared/application/application.error.js";
import type {
  AuthenticatedUser,
  UserRole,
} from "../../shared/domain/user.model.js";
import type { Account } from "../domain/account.model.js";
import type { IdentityCrypto, IdentityRepository } from "./identity.port.js";
import { accountUsername } from "./session.service.js";

const activationDuration = 24 * 60 * 60_000;

function isRole(value: unknown): value is UserRole {
  return value === "admin" || value === "ta" || value === "student";
}

function administrator(user: AuthenticatedUser | null): AuthenticatedUser {
  if (!user) throw new ApplicationError("authentication-required");
  if (user.role !== "admin") throw new ApplicationError("admin-role-required");
  return user;
}

export class AccountManagementService {
  constructor(
    private readonly accounts: IdentityRepository,
    private readonly crypto: IdentityCrypto,
    private readonly now: () => Date,
  ) {}

  list(actor: AuthenticatedUser | null, cursor: unknown) {
    administrator(actor);
    if (cursor !== undefined && accountUsername(cursor) !== cursor)
      throw new ApplicationError("invalid-account");
    return this.accounts.listAccounts(typeof cursor === "string" ? cursor : "");
  }

  create(actor: AuthenticatedUser | null, body: unknown) {
    const admin = administrator(actor);
    if (
      typeof body !== "object" ||
      body === null ||
      !("username" in body) ||
      !("role" in body) ||
      !isRole(body.role) ||
      !("displayName" in body) ||
      typeof body.displayName !== "string"
    )
      throw new ApplicationError("invalid-account");
    const username = accountUsername(body.username);
    const displayName = body.displayName.trim();
    if (!username || !displayName || displayName.length > 96)
      throw new ApplicationError("invalid-account");
    const account: Account = {
      id: this.crypto.issue(),
      username,
      displayName,
      role: body.role,
      active: true,
      activated: false,
    };
    const activationCode = this.crypto.issue();
    const now = this.now().getTime();
    const expiry = now + activationDuration;
    if (
      !this.accounts.create(
        account,
        this.crypto.digest(activationCode),
        expiry,
        admin.id,
        now,
      )
    )
      throw new ApplicationError("account-conflict");
    return {
      account,
      activationCode,
      expiresAt: new Date(expiry).toISOString(),
    };
  }

  change(actor: AuthenticatedUser | null, accountId: string, body: unknown) {
    const admin = administrator(actor);
    const current = this.accounts.getAccount(accountId);
    if (!current) throw new ApplicationError("account-not-found");
    if (
      typeof body !== "object" ||
      body === null ||
      (!("role" in body) && !("active" in body)) ||
      ("role" in body && !isRole(body.role)) ||
      ("active" in body && typeof body.active !== "boolean")
    )
      throw new ApplicationError("invalid-account");
    const role = "role" in body && isRole(body.role) ? body.role : current.role;
    const active =
      "active" in body && typeof body.active === "boolean"
        ? body.active
        : current.active;
    if (admin.id === accountId && (!active || role !== "admin"))
      throw new ApplicationError("account-conflict");
    const updated = this.accounts.changeAccount(
      accountId,
      { role, active },
      admin.id,
      this.now().getTime(),
    );
    if (!updated) throw new ApplicationError("account-not-found");
    return updated;
  }

  linkLegacy(
    actor: AuthenticatedUser | null,
    accountId: string,
    body: unknown,
  ) {
    const admin = administrator(actor);
    if (
      !body ||
      typeof body !== "object" ||
      !("legacyId" in body) ||
      typeof body.legacyId !== "string" ||
      !/^[a-zA-Z0-9._-]{1,128}$/.test(body.legacyId)
    )
      throw new ApplicationError("invalid-account");
    const outcome = this.accounts.linkLegacy(
      accountId,
      body.legacyId,
      admin.id,
      this.now().getTime(),
    );
    if (outcome === "missing") throw new ApplicationError("account-not-found");
    if (outcome === "conflict") throw new ApplicationError("account-conflict");
  }

  revoke(actor: AuthenticatedUser | null, accountId: string) {
    const admin = administrator(actor);
    if (
      !this.accounts.revokeSessions(accountId, admin.id, this.now().getTime())
    )
      throw new ApplicationError("account-not-found");
  }
}
