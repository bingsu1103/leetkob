import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { Appeal, AppealGrade } from "../domain/appeal.model.js";
import type {
  AppealListScope,
  AppealRepository,
} from "./appeal-repository.port.js";

const appealWindowMs = 168 * 60 * 60 * 1000;
const pageSize = 50;

function requireIdentity(user: AuthenticatedUser | null) {
  if (!user) throw new ApplicationError("authentication-required");
  return user;
}

function requireRole(user: AuthenticatedUser | null, role: "student" | "ta") {
  const actor = requireIdentity(user);
  if (actor.role !== role)
    throw new ApplicationError(
      role === "student" ? "student-role-required" : "ta-role-required",
    );
  return actor;
}

function readReason(body: unknown) {
  if (
    typeof body !== "object" ||
    body === null ||
    !("reason" in body) ||
    typeof body.reason !== "string"
  ) {
    throw new ApplicationError("invalid-appeal");
  }
  const reason = body.reason.trim();
  if (!reason || reason.length > 2000 || reason.includes("\0"))
    throw new ApplicationError("invalid-appeal");
  return reason;
}

function readDecision(body: unknown) {
  if (
    typeof body !== "object" ||
    body === null ||
    !("decision" in body) ||
    !("expectedVersion" in body) ||
    (body.decision !== "accepted" && body.decision !== "rejected") ||
    typeof body.expectedVersion !== "number" ||
    !Number.isSafeInteger(body.expectedVersion) ||
    body.expectedVersion < 1
  ) {
    throw new ApplicationError("invalid-appeal");
  }
  return {
    outcome: body.decision,
    expectedVersion: body.expectedVersion,
    reason: readReason(body),
  } as const;
}

function readCursor(value: unknown) {
  if (value === undefined) return "";
  if (
    typeof value !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(value)
  ) {
    throw new ApplicationError("invalid-appeal");
  }
  return value;
}

function reviseGrade(grade: AppealGrade, constraintId: string): AppealGrade {
  const deductions = grade.deductions.filter(
    (item) => item.constraint !== constraintId,
  );
  if (deductions.length === grade.deductions.length)
    throw new ApplicationError("appeal-conflict");
  return {
    ...grade,
    score: Math.max(
      0,
      10 - deductions.reduce((sum, item) => sum + item.deduction, 0),
    ),
    revision: grade.revision + 1,
    deductions,
  };
}

export class AppealWorkflowService {
  constructor(
    private readonly appeals: AppealRepository,
    private readonly now: () => Date,
  ) {}

  file(
    user: AuthenticatedUser | null,
    submissionId: string,
    constraintId: string,
    body: unknown,
  ): Appeal {
    const student = requireRole(user, "student");
    return this.appeals.transaction(() => {
      const grade = this.appeals.findGrade(submissionId);
      if (
        !grade ||
        grade.studentId !== student.id ||
        !this.appeals.isClassMember(student, grade.classId)
      ) {
        throw new ApplicationError("appeal-not-found");
      }
      const existing = this.appeals.findByDeduction(submissionId, constraintId);
      if (existing) {
        if (existing.reason !== readReason(body))
          throw new ApplicationError("appeal-conflict");
        return existing;
      }
      const deduction = grade.deductions.find(
        (item) => item.constraint === constraintId,
      );
      if (!deduction) throw new ApplicationError("appeal-not-found");
      const reason = readReason(body);
      const now = this.now();
      const publishedAt = Date.parse(grade.publishedAt);
      const deadline = publishedAt + appealWindowMs;
      if (now.getTime() < publishedAt || now.getTime() >= deadline)
        throw new ApplicationError("appeal-window-closed");
      return this.appeals.insert({
        submissionId,
        constraintId,
        labId: grade.labId,
        classId: grade.classId,
        studentId: student.id,
        deduction,
        filedGradeRevision: grade.revision,
        reason,
        filedAt: now.toISOString(),
        appealDeadline: new Date(deadline).toISOString(),
      });
    });
  }

  listMine(user: AuthenticatedUser | null, cursor?: unknown) {
    const student = requireRole(user, "student");
    return this.list({ studentId: student.id }, readCursor(cursor), (appeal) =>
      this.appeals.isClassMember(student, appeal.classId),
    );
  }

  listClass(user: AuthenticatedUser | null, classId: string, cursor?: unknown) {
    const ta = requireRole(user, "ta");
    if (!this.appeals.isClassMember(ta, classId))
      throw new ApplicationError("appeal-not-found");
    return this.list({ classId }, readCursor(cursor));
  }

  get(user: AuthenticatedUser | null, appealId: string): Appeal {
    const actor = requireIdentity(user);
    const appeal = this.appeals.findById(appealId);
    if (
      !appeal ||
      actor.role === "admin" ||
      (actor.role === "student" && appeal.studentId !== actor.id) ||
      !this.appeals.isClassMember(actor, appeal.classId)
    )
      throw new ApplicationError("appeal-not-found");
    return appeal;
  }

  resolve(
    user: AuthenticatedUser | null,
    appealId: string,
    body: unknown,
  ): Appeal {
    const ta = requireRole(user, "ta");
    return this.appeals.transaction(() => {
      const appeal = this.get(ta, appealId);
      const { outcome, reason, expectedVersion } = readDecision(body);
      if (appeal.state !== "pending") {
        if (
          appeal.state === outcome &&
          appeal.version === expectedVersion + 1 &&
          appeal.decision?.reason === reason &&
          appeal.decision.decidedBy === ta.id
        )
          return appeal;
        throw new ApplicationError("appeal-conflict");
      }
      if (appeal.version !== expectedVersion)
        throw new ApplicationError("stale-appeal");
      const grade = this.appeals.findGrade(appeal.submissionId);
      if (!grade) throw new ApplicationError("appeal-not-found");
      const decidedAt = this.now().toISOString();
      const revised =
        outcome === "accepted"
          ? reviseGrade(grade, appeal.constraintId)
          : grade;
      const resolved = this.appeals.saveDecision(appeal, outcome, {
        reason,
        decidedBy: ta.id,
        decidedAt,
        previousScore: grade.score,
        score: revised.score,
        gradeRevision: revised.revision,
      });
      if (!resolved) throw new ApplicationError("stale-appeal");
      if (outcome === "accepted")
        this.appeals.appendGradeRevision(revised, {
          appealId: appeal.id,
          reason,
          resolvedBy: ta.id,
          resolvedAt: decidedAt,
        });
      this.appeals.appendResolvedEvent({
        id: `appeal.resolved:${appeal.id}`,
        kind: "appeal.resolved",
        occurredAt: decidedAt,
        subjectId: appeal.id,
        classId: appeal.classId,
        recipientId: appeal.studentId,
      });
      return resolved;
    });
  }

  private list(
    scope: AppealListScope,
    cursor: string,
    isVisible?: (appeal: Appeal) => boolean,
  ) {
    const items: Appeal[] = [];
    for (const appeal of this.appeals.list(scope, cursor)) {
      if (isVisible && !isVisible(appeal)) continue;
      if (items.length === pageSize)
        return { items, nextCursor: items.at(-1)?.id ?? null };
      items.push(appeal);
    }
    return { items, nextCursor: null };
  }
}
