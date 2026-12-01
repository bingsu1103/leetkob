import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  Appeal,
  AppealDecision,
  AppealGrade,
  AppealGradeAdjustment,
  AppealOutcome,
  AppealResolvedEvent,
  NewAppeal,
} from "../domain/appeal.model.js";

export type AppealListScope = { studentId: string } | { classId: string };

export interface AppealRepository {
  transaction<T>(write: () => T): T;
  findGrade(submissionId: string): AppealGrade | undefined;
  isClassMember(user: AuthenticatedUser, classId: string): boolean;
  findByDeduction(
    submissionId: string,
    constraintId: string,
  ): Appeal | undefined;
  findById(id: string): Appeal | undefined;
  insert(appeal: NewAppeal): Appeal;
  list(scope: AppealListScope, cursor: string): Iterable<Appeal>;
  saveDecision(
    appeal: Appeal,
    outcome: AppealOutcome,
    decision: AppealDecision,
  ): Appeal | undefined;
  appendGradeRevision(
    grade: AppealGrade,
    adjustment: AppealGradeAdjustment,
  ): void;
  appendResolvedEvent(event: AppealResolvedEvent): void;
}
