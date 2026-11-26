import type { LabRepository } from "../../application/labs/lab-repository.port.js";
import type { Lab } from "../../domain/labs/lab.model.js";
import { publishLab } from "../../domain/labs/lab-lifecycle.policy.js";

export class InMemoryLabRepository implements LabRepository {
  private readonly labs = new Map<string, Lab>();
  private readonly taClassIds = new Map<string, Set<string>>();
  private readonly studentClassIds = new Map<string, Set<string>>();

  constructor(labs: readonly Lab[] = []) {
    for (const lab of labs) this.addLab(lab);
  }

  addLab(lab: Lab): void {
    this.labs.set(lab.id, lab);
  }

  findLab(labId: string): Readonly<Lab> | undefined {
    return this.labs.get(labId);
  }

  assignTaToClass(taId: string, classId: string): void {
    const classIds = this.taClassIds.get(taId) ?? new Set<string>();
    classIds.add(classId);
    this.taClassIds.set(taId, classIds);
  }

  enrollStudent(studentId: string, classId: string): void {
    const classIds = this.studentClassIds.get(studentId) ?? new Set<string>();
    classIds.add(classId);
    this.studentClassIds.set(studentId, classIds);
  }

  isTaAssigned(taId: string, classId: string): boolean {
    return this.taClassIds.get(taId)?.has(classId) === true;
  }

  isStudentEnrolled(studentId: string, classId: string): boolean {
    return this.studentClassIds.get(studentId)?.has(classId) === true;
  }

  publish(labId: string, taId: string, now: Date) {
    const lab = this.labs.get(labId);
    if (lab === undefined)
      throw new Error("Cannot publish a lab that was removed");
    return publishLab(lab, taId, now);
  }
}
