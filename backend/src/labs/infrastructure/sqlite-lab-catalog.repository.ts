import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  LabCatalogRepository,
  LabFilters,
} from "../application/lab-catalog.port.js";
import type {
  DraftDefinition,
  LabDraft,
  LabSummary,
  LabTemplate,
} from "../domain/lab-catalog.model.js";
import { MAX_LABS_PER_CLASS } from "../domain/lab-definition.policy.js";
import type { NewLab } from "../domain/lab.model.js";

type DraftRow = Omit<LabDraft, "definition"> & { definition: string };
type TemplateRow = Omit<LabTemplate, "definition"> & { definition: string };
const draftColumns =
  "id, class_id AS classId, version, definition, opened_lab_id AS openedLabId";
const templateColumns = "id, title, class_id AS classId, definition";

function draftOf(row: DraftRow): LabDraft {
  return { ...row, definition: JSON.parse(row.definition) as DraftDefinition };
}

function templateOf(row: TemplateRow): LabTemplate {
  return { ...row, definition: JSON.parse(row.definition) as DraftDefinition };
}

function page<T>(rows: T[], cursor: (row: T) => string) {
  const items = rows.slice(0, 25);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > 25 && last ? cursor(last) : null };
}

export class SqliteLabCatalogRepository implements LabCatalogRepository {
  constructor(private readonly db: DatabaseSync) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS lab_drafts (
        id TEXT PRIMARY KEY NOT NULL, class_id TEXT NOT NULL REFERENCES classroom_classes(id),
        version INTEGER NOT NULL, definition TEXT NOT NULL, opened_lab_id TEXT REFERENCES labs(id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS lab_drafts_class ON lab_drafts(class_id);
      CREATE TABLE IF NOT EXISTS lab_templates (
        id TEXT PRIMARY KEY NOT NULL, class_id TEXT NOT NULL REFERENCES classroom_classes(id),
        owner_id TEXT NOT NULL, title TEXT NOT NULL, definition TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS lab_templates_owner ON lab_templates(owner_id, id);
    `);
  }

  isClassActive(classId: string): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM classroom_classes WHERE id = ? AND status = 'active'",
        )
        .get(classId) !== undefined
    );
  }

  createDraft(classId: string, definition: DraftDefinition): LabDraft {
    const id = randomUUID();
    const result = this.db
      .prepare(
        `
      INSERT INTO lab_drafts(id, class_id, version, definition)
      SELECT ?, id, 1, ? FROM classroom_classes WHERE id = ? AND status = 'active'
    `,
      )
      .run(id, JSON.stringify(definition), classId);
    if (result.changes === 0) throw new ApplicationError("class-archived");
    return { id, classId, version: 1, definition, openedLabId: null };
  }

  getDraft(id: string): LabDraft | undefined {
    const row = this.db
      .prepare(`SELECT ${draftColumns} FROM lab_drafts WHERE id = ?`)
      .get(id) as DraftRow | undefined;
    return row && draftOf(row);
  }

  saveDraft(
    id: string,
    expectedVersion: number,
    definition: DraftDefinition,
  ): LabDraft | undefined {
    const row = this.db
      .prepare(
        `
      UPDATE lab_drafts
      SET definition = ?, version = version + 1
      WHERE id = ? AND version = ? AND opened_lab_id IS NULL AND EXISTS (
        SELECT 1 FROM classroom_classes WHERE id = lab_drafts.class_id AND status = 'active'
      )
      RETURNING ${draftColumns}
    `,
      )
      .get(JSON.stringify(definition), id, expectedVersion) as
      | DraftRow
      | undefined;
    return row && draftOf(row);
  }

  openDraft(draft: LabDraft, lab: NewLab): string {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.getDraft(draft.id);
      if (!current || current.version !== draft.version)
        throw new ApplicationError("draft-version-conflict");
      if (current.openedLabId) {
        this.db.exec("COMMIT");
        return current.openedLabId;
      }
      if (
        !this.db
          .prepare(
            "SELECT 1 FROM classroom_classes WHERE id = ? AND status = 'active'",
          )
          .get(lab.classId)
      )
        throw new ApplicationError("class-archived");

      const id = randomUUID();
      const result = this.db
        .prepare(
          `
        INSERT INTO labs(id, class_id, record)
        SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM labs WHERE class_id = ?) < ?
      `,
        )
        .run(
          id,
          lab.classId,
          JSON.stringify({ ...lab, id }),
          lab.classId,
          MAX_LABS_PER_CLASS,
        );
      if (result.changes !== 1) throw new ApplicationError("lab-limit");
      this.db
        .prepare("UPDATE lab_drafts SET opened_lab_id = ? WHERE id = ?")
        .run(id, draft.id);
      this.db.exec("COMMIT");
      return id;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  createTemplate(
    classId: string,
    ownerId: string,
    definition: DraftDefinition,
  ): LabTemplate {
    const id = randomUUID();
    const result = this.db
      .prepare(
        `
      INSERT INTO lab_templates(id, class_id, owner_id, title, definition)
      SELECT ?, id, ?, ?, ? FROM classroom_classes WHERE id = ? AND status = 'active'
    `,
      )
      .run(id, ownerId, definition.title, JSON.stringify(definition), classId);
    if (result.changes === 0) throw new ApplicationError("class-archived");
    return { id, classId, title: definition.title, definition };
  }

  getTemplate(id: string, ownerId: string): LabTemplate | undefined {
    const row = this.db
      .prepare(
        `SELECT ${templateColumns} FROM lab_templates WHERE id = ? AND owner_id = ?`,
      )
      .get(id, ownerId) as TemplateRow | undefined;
    return row && templateOf(row);
  }

  listTemplates(ownerId: string, q: string, cursor: string) {
    const rows = this.db
      .prepare(
        `
      SELECT ${templateColumns} FROM lab_templates t WHERE owner_id = ? AND id > ?
      AND instr(lower(title),lower(?)) > 0
      AND EXISTS(SELECT 1 FROM lab_class_members m WHERE m.user_id = t.owner_id AND m.role = 'ta' AND m.class_id = t.class_id)
      ORDER BY id LIMIT 26
    `,
      )
      .all(ownerId, cursor, q) as unknown as TemplateRow[];
    const result = page(rows, (row) => row.id);
    return { ...result, items: result.items.map(templateOf) };
  }

  listLabs(user: AuthenticatedUser, filters: LabFilters, now: Date) {
    const rows = this.db
      .prepare(
        `
      WITH catalog AS (
        SELECT id, class_id, json_extract(record, '$.title') AS title, json_extract(record, '$.deadline') AS deadline,
          CASE WHEN json_extract(record, '$.publishedAt') IS NOT NULL THEN 'published'
               WHEN json_extract(record, '$.deadline') <= ? THEN 'closed' ELSE 'open' END AS status
        FROM labs
        UNION ALL
        SELECT id, class_id, json_extract(definition, '$.title'), json_extract(definition, '$.deadline'), 'draft'
        FROM lab_drafts WHERE opened_lab_id IS NULL AND ? = 'ta'
      )
      SELECT id, class_id AS classId, title, deadline, status FROM catalog c
      WHERE (? IS NULL OR class_id = ?) AND (? IS NULL OR status = ?)
      AND (? IS NULL OR instr(lower(title),lower(?)) > 0)
      AND (? IS NULL OR (deadline <> '' AND deadline <= ?))
      AND (deadline || ':' || id) > ?
      AND (? = 'admin' OR EXISTS (SELECT 1 FROM lab_class_members m WHERE m.class_id = c.class_id AND m.user_id = ? AND m.role = ?))
      ORDER BY deadline, id LIMIT 26
    `,
      )
      .all(
        now.toISOString(),
        user.role,
        filters.classId,
        filters.classId,
        filters.status,
        filters.status,
        filters.q,
        filters.q,
        filters.dueBefore,
        filters.dueBefore,
        filters.cursor,
        user.role,
        user.id,
        user.role,
      ) as unknown as LabSummary[];
    return page(rows, (row) => row.deadline + ":" + row.id);
  }
}
