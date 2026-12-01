import type { UserRole } from "../../shared/domain/user.model.js";

export interface Account {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  activated: boolean;
}

export interface CredentialAccount extends Account {
  passwordHash: string | null;
  version: number;
}

export interface SessionProfile {
  id: string;
  role: UserRole;
  displayName: string;
  expiresAt: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
