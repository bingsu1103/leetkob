import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { LabRepository } from "./lab-repository.port.js";

export class ReadLabUseCase {
  constructor(private readonly labs: LabRepository) {}

  execute(user: AuthenticatedUser | null, labId: string) {
    if (!user) throw new ApplicationError("authentication-required");
    const lab = this.labs.findLab(labId);
    if (user.role === "ta") {
      if (!lab || !this.labs.isTaAssigned(user.id, lab.classId)) {
        throw new ApplicationError("ta-lab-not-found");
      }
    } else if (
      !lab ||
      user.role !== "student" ||
      !this.labs.isStudentEnrolled(user.id, lab.classId)
    ) {
      throw new ApplicationError("student-lab-not-found");
    }

    return {
      id: lab.id,
      title: lab.title,
      difficulty: lab.difficulty,
      topics: lab.topics,
      statement: lab.statement ?? "",
      deadline: lab.deadline.toISOString(),
      constraints: lab.constraints ?? [],
      publishedAt: lab.publishedAt?.toISOString() ?? null,
    };
  }
}
