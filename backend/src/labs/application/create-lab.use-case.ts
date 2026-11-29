import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import { parseLabDefinition } from "../domain/lab-definition.policy.js";
import type { LabRepository } from "./lab-repository.port.js";

export function requireClassTa(
  labs: Pick<LabRepository, "isTaAssigned">,
  user: AuthenticatedUser | null,
  classId: string,
): void {
  if (user === null) throw new ApplicationError("authentication-required");
  if (user.role !== "ta") throw new ApplicationError("ta-role-required");
  if (!labs.isTaAssigned(user.id, classId)) {
    throw new ApplicationError("ta-class-not-found");
  }
}

export class CreateLabUseCase {
  constructor(
    private readonly labs: Pick<LabRepository, "isTaAssigned">,
    private readonly create: NonNullable<LabRepository["create"]>,
    private readonly now: () => Date,
  ) {}

  execute(user: AuthenticatedUser | null, classId: string, body: unknown) {
    requireClassTa(this.labs, user, classId);
    const definition = parseLabDefinition(body);
    if (!definition || definition.deadline <= this.now()) {
      throw new ApplicationError("invalid-lab");
    }
    return this.create({
      ...definition,
      classId,
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    });
  }
}
