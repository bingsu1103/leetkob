import type { ConstraintDecision } from "../../constraints/application/constraint-checker.port.js";
import type { JudgeResult } from "../../judging/domain/judge.model.js";
import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { ReviewItem, ReviewRepository } from "./review-repository.port.js";

const pageSize = 25;
const verdicts = new Set<string>(["AC", "WA", "TLE", "MLE", "RE", "CE"]);
type TaskState = "pending" | "unsure" | "reviewed";
type TaskKey = readonly [string, string, string, string];

export interface ReviewTask {
  classId: string;
  labId: string;
  submissionId: string;
  constraintId: string;
  required: boolean;
  proposedVerdict: ConstraintDecision["verdict"];
  state: TaskState;
  assigneeId: string | null;
  version: number;
}

export interface WorklistLab {
  id: string;
  classId: string;
  title: string;
  deadline: string;
  publishedAt: string | null;
}

export interface OverviewSubmission {
  submissionId: string;
  studentId: string;
  status: "queued" | "running" | "judged";
  verdict: JudgeResult["verdict"] | null;
  counted: boolean;
}

export interface SubmissionStats {
  total: number;
  submitted: number;
  missing: number;
  attempts: number;
  judgingPending: number;
}

export interface ReviewWorklistRepository {
  classes(taId: string): { id: string; name: string }[];
  labs(taId: string, classId?: string): WorklistLab[];
  lab(taId: string, labId: string): WorklistLab | undefined;
  collaboration(
    labId: string,
  ): ReadonlyMap<string, { assigneeId: string | null; version: number }>;
  submissions(
    labId: string,
    verdict: string | null,
    cursor: string | null,
    limit: number,
  ): OverviewSubmission[];
  stats(lab: WorklistLab): SubmissionStats;
}

export function reviewTaskKey(submissionId: string, constraintId: string) {
  return JSON.stringify([submissionId, constraintId]);
}

function requireTa(user: AuthenticatedUser | null) {
  if (!user) throw new ApplicationError("authentication-required");
  if (user.role !== "ta") throw new ApplicationError("ta-role-required");
  return user;
}

function readState(value: unknown): TaskState | undefined {
  if (
    value === undefined ||
    value === "pending" ||
    value === "unsure" ||
    value === "reviewed"
  )
    return value;
  throw new ApplicationError("invalid-review");
}

function readTaskCursor(value: unknown): TaskKey | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.length <= 1024) {
    try {
      const parts: unknown = JSON.parse(value);
      if (
        Array.isArray(parts) &&
        parts.length === 4 &&
        parts.every((part: unknown) => typeof part === "string")
      ) {
        return parts as unknown as TaskKey;
      }
    } catch {
      throw new ApplicationError("invalid-review");
    }
  }
  throw new ApplicationError("invalid-review");
}

function compare(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortLabs(a: WorklistLab, b: WorklistLab) {
  return compare(a.deadline, b.deadline) || compare(a.id, b.id);
}

function keyOf(lab: WorklistLab, item: ReviewItem): TaskKey {
  return [lab.deadline, lab.id, item.submissionId, item.constraint.id];
}

function orderKeys(a: TaskKey, b: TaskKey) {
  return (
    compare(a[0], b[0]) ||
    compare(a[1], b[1]) ||
    compare(a[2], b[2]) ||
    compare(a[3], b[3])
  );
}

function reviewState(item: ReviewItem): TaskState {
  if (item.review) return "reviewed";
  return item.verdict === "unsure" ? "unsure" : "pending";
}

function matchesState(
  lab: WorklistLab,
  actual: TaskState,
  filter: TaskState | undefined,
) {
  if (lab.publishedAt && actual !== "reviewed") return false;
  return (
    filter === undefined ||
    actual === filter ||
    (filter === "pending" && actual === "unsure")
  );
}

export class ReadReviewWorklist {
  constructor(
    private readonly repository: ReviewWorklistRepository,
    private readonly reviews: Pick<ReviewRepository, "listReviews">,
    private readonly now: () => Date,
  ) {}

  tasks(
    user: AuthenticatedUser | null,
    classInput?: unknown,
    stateInput?: unknown,
    cursorInput?: unknown,
  ) {
    const ta = requireTa(user);
    let classId: string | undefined;
    if (classInput !== undefined) {
      if (
        typeof classInput !== "string" ||
        !classInput ||
        classInput.length > 256
      )
        throw new ApplicationError("invalid-review");
      if (!this.repository.classes(ta.id).some(({ id }) => id === classInput))
        throw new ApplicationError("ta-class-not-found");
      classId = classInput;
    }
    const state = readState(stateInput);
    const cursor = readTaskCursor(cursorInput);
    const items: ReviewTask[] = [];
    let lastKey: TaskKey | undefined;
    for (const lab of this.repository.labs(ta.id, classId).sort(sortLabs)) {
      if (
        cursor &&
        (compare(lab.deadline, cursor[0]) || compare(lab.id, cursor[1])) < 0
      )
        continue;
      if (lab.publishedAt && state && state !== "reviewed") continue;
      const projected = this.reviews
        .listReviews(lab.id)
        .map((item) => ({
          item,
          key: keyOf(lab, item),
          state: reviewState(item),
        }))
        .filter(
          (row) =>
            (!cursor || orderKeys(row.key, cursor) > 0) &&
            matchesState(lab, row.state, state),
        )
        .sort((a, b) => orderKeys(a.key, b.key));
      const metadata = this.repository.collaboration(lab.id);
      for (const row of projected) {
        if (items.length === pageSize)
          return { items, nextCursor: JSON.stringify(lastKey) };
        const { item } = row;
        const collaboration = metadata.get(
          reviewTaskKey(item.submissionId, item.constraint.id),
        );
        items.push({
          classId: lab.classId,
          labId: lab.id,
          submissionId: item.submissionId,
          constraintId: item.constraint.id,
          required: item.required,
          proposedVerdict: item.verdict,
          state: row.state,
          assigneeId: collaboration?.assigneeId ?? null,
          version: collaboration?.version ?? (item.review ? 2 : 1),
        });
        lastKey = row.key;
      }
    }
    return { items, nextCursor: null };
  }

  overview(
    user: AuthenticatedUser | null,
    labId: string,
    verdictInput?: unknown,
    cursorInput?: unknown,
  ) {
    const ta = requireTa(user);
    const lab = this.repository.lab(ta.id, labId);
    if (!lab) throw new ApplicationError("ta-lab-not-found");
    if (
      verdictInput !== undefined &&
      (typeof verdictInput !== "string" || !verdicts.has(verdictInput))
    )
      throw new ApplicationError("invalid-review");
    if (
      cursorInput !== undefined &&
      (typeof cursorInput !== "string" || !/^[\w.:-]{1,256}$/.test(cursorInput))
    ) {
      throw new ApplicationError("invalid-review");
    }
    const rows = this.repository.submissions(
      labId,
      verdictInput ?? null,
      cursorInput ?? null,
      pageSize + 1,
    );
    const items = rows.slice(0, pageSize);
    const { total, submitted, missing } = this.repository.stats(lab);
    return {
      items,
      nextCursor:
        rows.length > pageSize ? (items.at(-1)?.submissionId ?? null) : null,
      roster: { total, submitted, missing },
    };
  }

  dashboard(user: AuthenticatedUser | null) {
    const ta = requireTa(user);
    const classes = this.repository.classes(ta.id);
    const labs = this.repository.labs(ta.id).sort(sortLabs);
    const now = this.now().toISOString();
    return {
      classes,
      upcomingLabs: labs.filter(
        (lab) => !lab.publishedAt && lab.deadline >= now,
      ),
      countsByLab: labs.map((lab) => {
        const { submitted, missing, attempts, judgingPending } =
          this.repository.stats(lab);
        const reviews = lab.publishedAt
          ? []
          : this.reviews.listReviews(lab.id).filter((item) => !item.review);
        return {
          labId: lab.id,
          classId: lab.classId,
          title: lab.title,
          deadline: lab.deadline,
          submitted,
          missing,
          attempts,
          judgingPending,
          requiredPending: reviews.filter((item) => item.required).length,
          unsure: reviews.filter((item) => item.verdict === "unsure").length,
        };
      }),
    };
  }
}
