import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import type { Grade } from "../domain/grade.model.js";
import type { GradeRepository } from "./grade-repository.port.js";

function value(input: unknown): string | null {
  if (input === undefined || input === "") return null;
  if (typeof input !== "string" || input.length > 200)
    throw new ApplicationError("invalid-class");
  return input;
}

function page<T extends { submissionId: string }>(list: readonly T[]) {
  const items = list.slice(0, 25);
  return {
    items,
    nextCursor: list.length > 25 ? (items.at(-1)?.submissionId ?? null) : null,
  };
}

function cell(input: string | number): string {
  const text = String(input);
  const safe =
    typeof input === "string" && /^[\t\r\n ]*[=+\-@]|^[\t\r\n]/.test(text)
      ? "'" + text
      : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export class ReadGradebook {
  constructor(
    private readonly grades: GradeRepository,
    private readonly labs: LabRepository,
  ) {}

  mine(user: AuthenticatedUser | null, classId: unknown, cursor: unknown) {
    if (!user) throw new ApplicationError("authentication-required");
    if (user.role !== "student")
      throw new ApplicationError("student-role-required");
    const scope = value(classId);
    if (scope && !this.labs.isStudentEnrolled(user.id, scope))
      throw new ApplicationError("ta-class-not-found");
    return page(
      this.grades
        .listForStudent(user.id, scope, value(cursor) ?? "")
        .map((entry) => ({
          ...entry,
          title: this.title(entry.labId),
          history: this.grades.history(entry.submissionId),
          appeals: this.grades.appealIds(entry.submissionId, user.id),
        })),
    );
  }

  forClass(
    user: AuthenticatedUser | null,
    classId: string,
    labId: unknown,
    cursor: unknown,
  ) {
    const filter = this.classScope(user, classId, labId);
    return page(
      this.grades
        .listForClass(classId, filter, value(cursor) ?? "")
        .map((entry) => this.row(entry)),
    );
  }

  csv(user: AuthenticatedUser | null, classId: string, labId: unknown) {
    const filter = this.classScope(user, classId, labId);
    const entries = this.grades
      .listForClass(classId, filter, "", -1)
      .map((entry) => this.row(entry));
    const headings = [
      "Mã sinh viên",
      "Tên hiển thị",
      "Mã lab",
      "Điểm",
      "Ngày công bố",
      "Phiên bản",
    ];
    return (
      "\uFEFF" +
      [
        headings.map(cell).join(","),
        ...entries.map(
          ({ studentId, studentName, labId, score, publishedAt, revision }) =>
            [studentId, studentName, labId, score, publishedAt, revision]
              .map(cell)
              .join(","),
        ),
      ].join("\r\n") +
      "\r\n"
    );
  }

  private classScope(
    user: AuthenticatedUser | null,
    classId: string,
    labId: unknown,
  ) {
    if (!user) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");
    if (!this.labs.isTaAssigned(user.id, classId))
      throw new ApplicationError("ta-class-not-found");
    const filter = value(labId);
    if (filter && this.labs.findLab(filter)?.classId !== classId)
      throw new ApplicationError("ta-lab-not-found");
    return filter;
  }

  private row(entry: Grade) {
    const { studentId, labId, submissionId, score, revision, publishedAt } =
      entry;
    return {
      studentId,
      labId,
      submissionId,
      score,
      revision,
      publishedAt,
      studentName: this.grades.studentName(studentId),
      title: this.title(labId),
    };
  }

  private title(labId: string) {
    return this.labs.findLab(labId)?.title ?? labId;
  }
}
