import {
  isDifficulty,
  normalizeTopic,
} from "../domain/lab-classification.policy.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { DraftDefinition } from "../domain/lab-catalog.model.js";
import { parseLabDefinition } from "../domain/lab-definition.policy.js";
import { parseDraft } from "../domain/lab-draft.policy.js";
import type { LabCatalogRepository } from "./lab-catalog.port.js";
import type { LabRepository } from "./lab-repository.port.js";

const blank: DraftDefinition = {
  title: "",
  statement: "",
  deadline: "",
  tests: [],
  constraints: [],
  outputComparison: "exact",
};

function requireUser(user: AuthenticatedUser | null) {
  if (!user) throw new ApplicationError("authentication-required");
  return user;
}

function fields(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new ApplicationError("invalid-lab");
  return body;
}

function query(value: unknown, limit = 200): string | null {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > limit)
    throw new ApplicationError("invalid-lab");
  return value.trim();
}

function version(body: object): number {
  if (
    !("expectedVersion" in body) ||
    typeof body.expectedVersion !== "number" ||
    !Number.isSafeInteger(body.expectedVersion) ||
    body.expectedVersion < 1
  )
    throw new ApplicationError("invalid-lab");
  return body.expectedVersion;
}

export class LabDraftService {
  constructor(
    private readonly catalog: LabCatalogRepository,
    private readonly labs: LabRepository,
    private readonly now: () => Date,
  ) {}

  authorizeDraft(user: AuthenticatedUser | null, id: string) {
    const actor = requireUser(user);
    const draft = this.catalog.getDraft(id);
    if (
      !draft ||
      actor.role !== "ta" ||
      !this.labs.isTaAssigned(actor.id, draft.classId)
    )
      throw new ApplicationError("draft-not-found");
    return draft;
  }

  preflightDraft(user: AuthenticatedUser, id: string) {
    const draft = this.catalog.getDraft(id);
    if (
      !draft ||
      user.role !== "ta" ||
      !this.labs.isTaAssigned(user.id, draft.classId)
    )
      return undefined;
    const { outputComparison, tests } = draft.definition;
    return {
      version: draft.version,
      classArchived: !this.catalog.isClassActive(draft.classId),
      tests:
        outputComparison === "ignore-trailing-whitespace"
          ? tests.map((test) => ({ ...test, outputComparison }))
          : tests,
    };
  }

  list(
    user: AuthenticatedUser | null,
    classId: string | null,
    input: Record<string, unknown>,
  ) {
    const actor = requireUser(user);
    if (classId && actor.role !== "admin") {
      const enrolled =
        actor.role === "ta"
          ? this.labs.isTaAssigned(actor.id, classId)
          : this.labs.isStudentEnrolled(actor.id, classId);
      if (!enrolled) throw new ApplicationError("ta-class-not-found");
    }
    const status = query(input.status);
    if (
      status !== null &&
      status !== "open" &&
      status !== "closed" &&
      status !== "published" &&
      status !== "draft"
    )
      throw new ApplicationError("invalid-lab");
    const difficulty = query(input.difficulty);
    if (
      difficulty !== null &&
      difficulty !== "unclassified" &&
      !isDifficulty(difficulty)
    )
      throw new ApplicationError("invalid-lab");
    const topic = normalizeTopic(query(input.topic) ?? "").toLowerCase();
    const dueBefore = query(input.dueBefore, 32);
    if (dueBefore && !Number.isFinite(Date.parse(dueBefore)))
      throw new ApplicationError("invalid-lab");
    return this.catalog.listLabs(
      actor,
      {
        classId,
        status,
        difficulty,
        topic: topic || null,
        q: query(input.q),
        dueBefore: dueBefore ? new Date(dueBefore).toISOString() : null,
        cursor: query(input.cursor) ?? "",
      },
      this.now(),
    );
  }

  create(user: AuthenticatedUser | null, classId: string, input: unknown) {
    const actor = requireUser(user);
    if (actor.role !== "ta") throw new ApplicationError("ta-role-required");
    if (!this.labs.isTaAssigned(actor.id, classId))
      throw new ApplicationError("ta-class-not-found");
    const body = fields(input ?? {});
    if ("templateId" in body) {
      const template =
        typeof body.templateId === "string"
          ? this.catalog.getTemplate(body.templateId, actor.id)
          : undefined;
      if (!template || !this.labs.isTaAssigned(actor.id, template.classId))
        throw new ApplicationError("draft-not-found");
      return this.catalog.createDraft(classId, {
        ...template.definition,
        deadline: "",
      });
    }
    const definition =
      "definition" in body ? parseDraft(body.definition) : blank;
    if (!definition) throw new ApplicationError("invalid-lab");
    return this.catalog.createDraft(classId, definition);
  }

  save(user: AuthenticatedUser | null, id: string, input: unknown) {
    const draft = this.authorizeDraft(user, id);
    const body = fields(input);
    const expected = version(body);
    const definition =
      "definition" in body ? parseDraft(body.definition) : undefined;
    if (!definition) throw new ApplicationError("invalid-lab");
    if (draft.openedLabId || draft.version !== expected)
      throw new ApplicationError("draft-version-conflict");
    const saved = this.catalog.saveDraft(id, expected, definition);
    if (!saved) throw new ApplicationError("draft-version-conflict");
    return saved;
  }

  preview(user: AuthenticatedUser | null, id: string) {
    const draft = this.authorizeDraft(user, id);
    const { title, statement, deadline, constraints, difficulty, topics } =
      draft.definition;
    return {
      id,
      title,
      statement,
      deadline,
      constraints,
      difficulty,
      topics,
      publishedAt: null,
    };
  }

  open(user: AuthenticatedUser | null, id: string, input: unknown) {
    const draft = this.authorizeDraft(user, id);
    const expected = version(fields(input));
    if (draft.version !== expected)
      throw new ApplicationError("draft-version-conflict");
    if (draft.openedLabId) return { id: draft.openedLabId };
    const definition = parseLabDefinition(draft.definition);
    if (!definition || definition.deadline <= this.now())
      throw new ApplicationError("invalid-lab");
    return {
      id: this.catalog.openDraft(draft, {
        ...definition,
        classId: draft.classId,
        pendingReviewCount: 0,
        publishedAt: null,
        publishedBy: null,
      }),
    };
  }

  templates(user: AuthenticatedUser | null, q: unknown, cursor: unknown) {
    const actor = requireUser(user);
    if (actor.role !== "ta") throw new ApplicationError("ta-role-required");
    return this.catalog.listTemplates(
      actor.id,
      query(q) ?? "",
      query(cursor) ?? "",
    );
  }

  template(user: AuthenticatedUser | null, input: unknown) {
    const actor = requireUser(user);
    if (actor.role !== "ta") throw new ApplicationError("ta-role-required");
    const body = fields(input);
    if ("draftId" in body && typeof body.draftId === "string") {
      const draft = this.authorizeDraft(actor, body.draftId);
      if (!draft.definition.title.trim())
        throw new ApplicationError("invalid-lab");
      return this.catalog.createTemplate(
        draft.classId,
        actor.id,
        draft.definition,
      );
    }
    const lab =
      "labId" in body && typeof body.labId === "string"
        ? this.labs.findLab(body.labId)
        : undefined;
    if (!lab || !this.labs.isTaAssigned(actor.id, lab.classId))
      throw new ApplicationError("ta-lab-not-found");
    return this.catalog.createTemplate(lab.classId, actor.id, {
      title: lab.title,
      ...(lab.difficulty && { difficulty: lab.difficulty }),
      ...(lab.topics && { topics: lab.topics }),
      statement: lab.statement ?? "",
      deadline: "",
      tests: (lab.tests ?? []).map(({ input, expectedOutput }) => ({
        input,
        expectedOutput,
      })),
      constraints: lab.constraints ?? [],
      outputComparison: lab.tests?.[0]?.outputComparison ?? "exact",
    });
  }
}
