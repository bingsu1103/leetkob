import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { Page } from "../../identity/domain/account.model.js";
import type {
  ClassStatus,
  ClassSummary,
  Member,
  MemberRole,
  RosterPreview,
  RosterResult,
  Term,
} from "../domain/class.model.js";

export interface ClassRepository {
  term(id: string): Term | undefined;
  listTerms(cursor: string): Page<Term>;
  createTerm(name: string, by: string, now: Date): Term;
  updateTerm(
    id: string,
    name: string,
    status: ClassStatus,
    by: string,
    now: Date,
  ): Term;
  readClass(id: string): ClassSummary | undefined;
  listClasses(
    user: AuthenticatedUser,
    termId: string | undefined,
    cursor: string,
  ): Page<ClassSummary>;
  createClass(
    termId: string,
    name: string,
    by: string,
    now: Date,
  ): ClassSummary;
  updateClass(
    id: string,
    name: string,
    status: ClassStatus,
    by: string,
    now: Date,
  ): ClassSummary;
  isMember(id: string, userId: string, role: MemberRole): boolean;
  members(id: string, cursor: string): Page<Member>;
  setMember(
    id: string,
    accountId: string,
    role: MemberRole,
    present: boolean,
    by: AuthenticatedUser,
    now: Date,
  ): void;
  previewRoster(
    id: string,
    entries: readonly { line: number; username: string }[],
    by: AuthenticatedUser,
    now: Date,
  ): RosterPreview;
  commitRoster(
    id: string,
    previewId: string,
    by: AuthenticatedUser,
    now: Date,
  ): RosterResult;
}
