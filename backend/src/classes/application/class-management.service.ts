import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { ClassStatus, MemberRole, Term } from "../domain/class.model.js";
import type { ClassRepository } from "./class-repository.port.js";

function identity(user: AuthenticatedUser | null) {
  if (!user) throw new ApplicationError("authentication-required");
  return user;
}

function admin(user: AuthenticatedUser | null) {
  const actor = identity(user);
  if (actor.role !== "admin") throw new ApplicationError("admin-role-required");
  return actor;
}

function nameOf(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 96)
    throw new ApplicationError("invalid-class");
  return value.trim();
}

function edits(
  current: Term,
  body: unknown,
): { name: string; status: ClassStatus } {
  if (
    typeof body !== "object" ||
    body === null ||
    (!("name" in body) && !("status" in body))
  )
    throw new ApplicationError("invalid-class");
  const name = "name" in body ? nameOf(body.name) : current.name;
  const status = "status" in body ? body.status : current.status;
  if (status !== "active" && status !== "archived")
    throw new ApplicationError("invalid-class");
  return { name, status };
}

function listCursor(value: unknown) {
  if (value === undefined) return "";
  if (typeof value !== "string" || !/^[\w.:-]{1,256}$/.test(value))
    throw new ApplicationError("invalid-class");
  return value;
}

export class ClassManagementService {
  constructor(
    private readonly classes: ClassRepository,
    private readonly now: () => Date,
  ) {}

  terms(user: AuthenticatedUser | null, cursor: unknown) {
    admin(user);
    return this.classes.listTerms(listCursor(cursor));
  }

  createTerm(user: AuthenticatedUser | null, body: unknown) {
    const actor = admin(user);
    return this.classes.createTerm(
      nameOf(
        typeof body === "object" && body !== null && "name" in body
          ? body.name
          : undefined,
      ),
      actor.id,
      this.now(),
    );
  }

  updateTerm(user: AuthenticatedUser | null, id: string, body: unknown) {
    const actor = admin(user);
    const current = this.classes.term(id);
    if (!current) throw new ApplicationError("term-not-found");
    const { name, status } = edits(current, body);
    return this.classes.updateTerm(id, name, status, actor.id, this.now());
  }

  list(user: AuthenticatedUser | null, termId: unknown, cursor: unknown) {
    const actor = identity(user);
    if (termId !== undefined && typeof termId !== "string")
      throw new ApplicationError("invalid-class");
    return this.classes.listClasses(actor, termId, listCursor(cursor));
  }

  read(user: AuthenticatedUser | null, id: string) {
    const actor = identity(user);
    const entry = this.classes.readClass(id);
    if (
      !entry ||
      (actor.role !== "admin" &&
        !this.classes.isMember(id, actor.id, actor.role))
    )
      throw new ApplicationError("ta-class-not-found");
    return entry;
  }

  createClass(user: AuthenticatedUser | null, body: unknown) {
    const actor = admin(user);
    if (
      typeof body !== "object" ||
      body === null ||
      !("termId" in body) ||
      typeof body.termId !== "string" ||
      !("name" in body)
    )
      throw new ApplicationError("invalid-class");
    const term = this.classes.term(body.termId);
    if (!term) throw new ApplicationError("term-not-found");
    if (term.status !== "active") throw new ApplicationError("class-archived");
    return this.classes.createClass(
      term.id,
      nameOf(body.name),
      actor.id,
      this.now(),
    );
  }

  updateClass(user: AuthenticatedUser | null, id: string, body: unknown) {
    const actor = admin(user);
    const current = this.read(actor, id);
    const { name, status } = edits(current, body);
    return this.classes.updateClass(id, name, status, actor.id, this.now());
  }

  members(user: AuthenticatedUser | null, id: string, cursor: unknown) {
    const actor = identity(user);
    if (actor.role === "student")
      throw new ApplicationError("ta-role-required");
    this.read(actor, id);
    return this.classes.members(id, listCursor(cursor));
  }

  changeMember(
    user: AuthenticatedUser | null,
    id: string,
    accountId: string,
    role: MemberRole,
    present: boolean,
  ) {
    const actor = role === "ta" ? admin(user) : this.staff(user, id);
    const entry = this.read(actor, id);
    if (entry.status === "archived")
      throw new ApplicationError("class-archived");
    this.classes.setMember(id, accountId, role, present, actor, this.now());
  }

  staff(user: AuthenticatedUser | null, id: string) {
    const actor = identity(user);
    if (actor.role === "student")
      throw new ApplicationError("ta-role-required");
    this.read(actor, id);
    return actor;
  }
}
