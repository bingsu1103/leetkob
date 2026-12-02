import type { Grade, GradeRevision } from "../domain/grade.model.js";

export interface GradeRepository {
  read(submissionId: string): Grade | undefined;
  listForStudent(
    studentId: string,
    classId: string | null,
    cursor: string,
  ): readonly Grade[];
  listForClass(
    classId: string,
    labId: string | null,
    cursor: string,
    limit?: number,
  ): readonly Grade[];
  history(submissionId: string): readonly GradeRevision[];
  appealIds(submissionId: string, studentId: string): Record<string, string>;
  studentName(studentId: string): string;
}
