import { ApplicationError } from "../../shared/application/application.error.js";
import type { SessionProfile } from "../domain/account.model.js";
import type { IdentityCrypto, IdentityRepository } from "./identity.port.js";

const minute = 60_000;
export const sessionDuration = 8 * 60 * minute;
const usernamePattern = /^[a-z0-9][a-z0-9._@-]{2,63}$/;

export function accountUsername(value: unknown) {
  if (typeof value !== "string") return undefined;
  const username = value.trim().toLowerCase();
  return usernamePattern.test(username) ? username : undefined;
}

function password(value: unknown): value is string {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

export class SessionService {
  private readonly attempts = new Map<
    string,
    { since: number; count: number }
  >();

  constructor(
    private readonly accounts: IdentityRepository,
    private readonly crypto: IdentityCrypto,
    private readonly now: () => Date,
  ) {}

  async activate(body: unknown, address: string): Promise<void> {
    this.limit("activate:" + address);
    if (
      typeof body !== "object" ||
      body === null ||
      !("code" in body) ||
      typeof body.code !== "string" ||
      !/^[\w-]{43}$/.test(body.code) ||
      !("password" in body) ||
      !password(body.password)
    )
      throw new ApplicationError("invalid-account");
    const hash = await this.crypto.hashPassword(body.password);
    if (
      !this.accounts.activate(
        this.crypto.digest(body.code),
        hash,
        this.now().getTime(),
      )
    )
      throw new ApplicationError("invalid-credentials");
  }

  async signIn(
    body: unknown,
    address: string,
  ): Promise<{ token: string; profile: SessionProfile }> {
    this.limit("login:" + address);
    if (
      typeof body !== "object" ||
      body === null ||
      !("username" in body) ||
      !("password" in body) ||
      typeof body.password !== "string" ||
      body.password.length > 128
    )
      throw new ApplicationError("invalid-account");

    const username = accountUsername(body.username);
    const account = username
      ? this.accounts.getByUsername(username)
      : undefined;
    const verified = await this.crypto.verifyPassword(
      body.password,
      account?.passwordHash ?? null,
    );
    if (!verified || !account?.active)
      throw new ApplicationError("invalid-credentials");

    const token = this.crypto.issue();
    const now = this.now().getTime();
    const expiry = now + sessionDuration;
    if (
      !this.accounts.openSession(
        account,
        this.crypto.digest(token),
        expiry,
        now,
      )
    )
      throw new ApplicationError("invalid-credentials");
    return {
      token,
      profile: {
        id: account.id,
        role: account.role,
        displayName: account.displayName,
        expiresAt: new Date(expiry).toISOString(),
      },
    };
  }

  current(token: string | undefined): SessionProfile | undefined {
    return token
      ? this.accounts.getSession(
          this.crypto.digest(token),
          this.now().getTime(),
        )
      : undefined;
  }

  authenticatedAccount(token: string | undefined) {
    const profile = this.current(token);
    return profile
      ? { accountId: profile.id, user: this.accounts.principal(profile) }
      : undefined;
  }

  end(token: string | undefined): void {
    if (token) this.accounts.endSession(this.crypto.digest(token));
  }

  private limit(key: string) {
    const now = this.now().getTime();
    const found = this.attempts.get(key);
    if (found && now - found.since < minute) {
      found.count += 1;
      if (found.count > 20)
        throw new ApplicationError("authentication-rate-limit");
      return;
    }
    if (this.attempts.size >= 4096) {
      for (const [address, entry] of this.attempts) {
        if (now - entry.since >= minute) this.attempts.delete(address);
      }
      if (this.attempts.size >= 4096)
        throw new ApplicationError("authentication-rate-limit");
    }
    this.attempts.set(key, { since: now, count: 1 });
  }
}
