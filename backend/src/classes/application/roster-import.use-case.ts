import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { ClassRepository } from "./class-repository.port.js";
import type { ClassManagementService } from "./class-management.service.js";

export class RosterImport {
  constructor(
    private readonly classes: ClassManagementService,
    private readonly repository: ClassRepository,
    private readonly now: () => Date,
  ) {}

  preview(user: AuthenticatedUser | null, id: string, body: unknown) {
    const staff = this.classes.staff(user, id);
    if (
      typeof body !== "object" ||
      body === null ||
      !("csv" in body) ||
      typeof body.csv !== "string" ||
      body.csv.length > 100_000
    )
      throw new ApplicationError("invalid-roster");
    const lines = body.csv
      .replace(/^\uFEFF/, "")
      .trimEnd()
      .split(/\r?\n/);
    const header = lines
      .shift()
      ?.trim()
      .replace(/^"username"$/, "username");
    if (header !== "username" || lines.length === 0 || lines.length > 1000)
      throw new ApplicationError("invalid-roster");
    const rows = lines.map((value, index) => ({
      line: index + 2,
      username: value
        .trim()
        .replace(/^"([^"]*)"$/, "$1")
        .toLowerCase(),
    }));
    return this.repository.previewRoster(id, rows, staff, this.now());
  }

  commit(user: AuthenticatedUser | null, id: string, previewId: string) {
    const staff = this.classes.staff(user, id);
    return this.repository.commitRoster(id, previewId, staff, this.now());
  }
}
