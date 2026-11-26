import type { PublicationOutcome } from "../../domain/labs/lab-lifecycle.policy.js";
import type { Lab } from "../../domain/labs/lab.model.js";

export interface LabRepository {
  findLab(labId: string): Readonly<Lab> | undefined;
  isTaAssigned(taId: string, classId: string): boolean;
  isStudentEnrolled(studentId: string, classId: string): boolean;
  // Apply publication rules and preserve the first audit fields in one operation.
  publish(labId: string, taId: string, now: Date): PublicationOutcome;
}
