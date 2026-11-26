export type UserRole = "admin" | "ta" | "student";

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
}
