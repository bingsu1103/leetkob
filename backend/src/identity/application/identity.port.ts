import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  Account,
  CredentialAccount,
  Page,
  SessionProfile,
} from "../domain/account.model.js";

export interface IdentityCrypto {
  issue(): string;
  digest(value: string): string;
  hashPassword(value: string): Promise<string>;
  verifyPassword(value: string, hash: string | null): Promise<boolean>;
}

export interface IdentityRepository {
  principal(profile: SessionProfile): AuthenticatedUser;
  linkLegacy(
    id: string,
    legacyId: string,
    actor: string,
    now: number,
  ): "linked" | "missing" | "conflict";
  create(
    account: Account,
    digest: string,
    expiresAt: number,
    actor: string,
    now: number,
  ): boolean;
  getByUsername(username: string): CredentialAccount | undefined;
  getAccount(id: string): Account | undefined;
  listAccounts(cursor: string): Page<Account>;
  activate(digest: string, hash: string, now: number): boolean;
  openSession(
    account: CredentialAccount,
    digest: string,
    expiry: number,
    now: number,
  ): boolean;
  getSession(digest: string, now: number): SessionProfile | undefined;
  endSession(digest: string): void;
  changeAccount(
    id: string,
    patch: Pick<Account, "active" | "role">,
    actor: string,
    now: number,
  ): Account | undefined;
  revokeSessions(id: string, actor: string, now: number): boolean;
}
