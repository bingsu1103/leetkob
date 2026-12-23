import type { LabRepository } from "../../labs/application/lab-repository.port.js";
import type { LabStatus } from "../../labs/domain/lab-catalog.model.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";

// The state of the last receipt, which is the counted attempt.
export type AttemptState = "missing" | "pending" | "not-accepted" | "accepted";

interface ProgressLab {
  labId: string;
  title: string;
  deadline: string;
  status: Exclude<LabStatus, "draft">;
}

export interface StudentLabProgress extends ProgressLab {
  classId: string;
  attempt: AttemptState;
}

export interface ClassAttempt {
  studentId: string;
  labId: string;
  attempt: AttemptState;
}

export interface ProgressRepository {
  studentLabs(studentId: string, now: Date): StudentLabProgress[];
  classLabs(classId: string, now: Date): ProgressLab[];
  classStudents(classId: string): { id: string; displayName: string }[];
  classAttempts(classId: string): ClassAttempt[];
}

export class ReadProgressUseCase {
  constructor(
    private readonly labs: Pick<LabRepository, "isTaAssigned">,
    private readonly progress: ProgressRepository,
    private readonly now: () => Date,
  ) {}

  mine(user: AuthenticatedUser | null) {
    if (!user) throw new ApplicationError("authentication-required");
    if (user.role !== "student")
      throw new ApplicationError("student-role-required");
    return { items: this.progress.studentLabs(user.id, this.now()) };
  }

  ofClass(user: AuthenticatedUser | null, classId: string) {
    if (!user) throw new ApplicationError("authentication-required");
    if (user.role !== "ta") throw new ApplicationError("ta-role-required");
    if (!this.labs.isTaAssigned(user.id, classId))
      throw new ApplicationError("ta-class-not-found");

    const totals = new Map(
      this.progress
        .classStudents(classId)
        .map((student) => [
          student.id,
          { ...student, submitted: 0, accepted: 0 },
        ]),
    );
    const missing = new Map<string, string[]>();
    for (const { studentId, labId, attempt } of this.progress.classAttempts(
      classId,
    )) {
      const student = totals.get(studentId);
      if (!student) continue;
      if (attempt === "missing") {
        missing.set(labId, [...(missing.get(labId) ?? []), studentId]);
        continue;
      }
      student.submitted += 1;
      if (attempt === "accepted") student.accepted += 1;
    }
    return {
      students: [...totals.values()].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, "vi"),
      ),
      labs: this.progress
        .classLabs(classId, this.now())
        .map((lab) => ({ ...lab, missing: missing.get(lab.labId) ?? [] })),
    };
  }
}
