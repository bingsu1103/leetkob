import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { Page } from "../../identity/domain/account.model.js";
import type {
  DraftDefinition,
  LabDraft,
  LabStatus,
  LabSummary,
  LabTemplate,
} from "../domain/lab-catalog.model.js";
import type { NewLab } from "../domain/lab.model.js";
import type {
  DifficultyGroup,
  ClassProgress,
} from "../domain/lab-classification.policy.js";

export interface LabFilters {
  difficulty: DifficultyGroup | null;
  topic: string | null;
  classId: string | null;
  status: LabStatus | null;
  q: string | null;
  dueBefore: string | null;
  cursor: string;
}

export interface LabCatalogRepository {
  isClassActive(classId: string): boolean;
  createDraft(classId: string, definition: DraftDefinition): LabDraft;
  getDraft(id: string): LabDraft | undefined;
  saveDraft(
    id: string,
    expectedVersion: number,
    definition: DraftDefinition,
  ): LabDraft | undefined;
  openDraft(draft: LabDraft, lab: NewLab): string;
  createTemplate(
    classId: string,
    ownerId: string,
    definition: DraftDefinition,
  ): LabTemplate;
  getTemplate(id: string, ownerId: string): LabTemplate | undefined;
  listTemplates(ownerId: string, q: string, cursor: string): Page<LabTemplate>;
  listLabs(
    user: AuthenticatedUser,
    filters: LabFilters,
    now: Date,
  ): Page<LabSummary> & {
    availableTopics?: string[];
    progress?: ClassProgress;
  };
}
