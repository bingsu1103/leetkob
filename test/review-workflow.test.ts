import { describe, expect, it } from "vitest";

import { PublishLabUseCase } from "../backend/src/labs/application/publish-lab.use-case.js";
import type { Lab } from "../backend/src/labs/domain/lab.model.js";
import { InMemoryLabRepository } from "../backend/src/labs/infrastructure/in-memory-lab.repository.js";
import { ReviewWorkflowService } from "../backend/src/reviews/application/review-workflow.service.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";

const ta = { id: "ta-a", role: "ta" } as const;
const outsider = { id: "ta-b", role: "ta" } as const;
const source = "int main() {\r\n  return 0;\r\n}";
const constraint = { id: "C1", text: "Use merge sort.", deduction: 2 };
const reason = "The approach does not implement merge sort.";
const now = new Date("2026-11-27T13:05:00Z");

function setup() {
  const lab: Lab = {
    id: "lab-a",
    classId: "class-a",
    title: "Sort lab",
    deadline: new Date("2026-11-27T13:00:00Z"),
    pendingReviewCount: 0,
    publishedAt: null,
    publishedBy: null,
  };
  const labs = new InMemoryLabRepository([lab]);
  labs.assignTaToClass(ta.id, lab.classId);
  const queue = new SqliteSubmissionQueue(":memory:");
  const submissionId = queue.enqueue(
    lab.id,
    "student-a",
    "first",
    source,
    [],
    [constraint],
  ).id;
  return { lab, labs, queue, submissionId };
}

describe("TA decision and Publish workflow", () => {
  it("blocks Publish until judging and manual review finish, retaining the first audit", () => {
    const { lab, labs, queue, submissionId } = setup();
    try {
      const publish = new PublishLabUseCase(labs, () => now, queue.reviews);
      const service = new ReviewWorkflowService(labs, queue.reviews, () => now);
      expect(() => publish.publish(ta, lab.id)).toThrow("reviews-pending");
      const claim = queue.claim(0, 1000);
      if (!claim) throw new Error("Missing queued submission");
      queue.complete(claim, { verdict: "AC", tests: [] }, [
        {
          constraint: constraint.id,
          verdict: "unsure",
          evidence: [],
          method: "model-off",
        },
      ]);
      expect(() => publish.publish(ta, lab.id)).toThrow("reviews-pending");
      expect(() =>
        service.submit(ta, lab.id, submissionId, constraint.id, {
          decision: "confirm",
          reason,
        }),
      ).toThrow("invalid-review");
      expect(() =>
        service.submit(ta, lab.id, submissionId, constraint.id, {
          decision: "confirm",
          reason,
          lines: [10],
        }),
      ).toThrow("invalid-review");
      expect(
        service.submit(ta, lab.id, submissionId, constraint.id, {
          decision: "confirm",
          reason,
          lines: [2],
        }),
      ).toMatchObject({
        review: {
          verdict: "violation",
          evidence: [{ line: 2, text: "  return 0;" }],
          reason,
        },
      });
      expect(publish.publish(ta, lab.id)).toEqual({
        publishedAt: now,
        publishedBy: ta.id,
      });
      expect(() =>
        service.submit(ta, lab.id, submissionId, constraint.id, {
          decision: "dismiss",
          reason,
        }),
      ).toThrow("reviews-closed");
      expect(publish.publish(ta, lab.id)).toEqual({
        publishedAt: now,
        publishedBy: ta.id,
      });
    } finally {
      queue.close();
    }
  });

  it("authorizes the assigned TA before exposing source and review eligibility", () => {
    const { lab, labs, queue, submissionId } = setup();
    try {
      const service = new ReviewWorkflowService(labs, queue.reviews, () => now);
      expect(() => service.list(null, lab.id)).toThrow(
        "authentication-required",
      );
      expect(() =>
        service.list({ id: "student-a", role: "student" }, lab.id),
      ).toThrow("ta-role-required");
      expect(() => service.list(outsider, lab.id)).toThrow("ta-lab-not-found");
      expect(() => service.read(outsider, lab.id, submissionId)).toThrow(
        "ta-lab-not-found",
      );
      expect(() =>
        service.submit(outsider, lab.id, submissionId, constraint.id, {}),
      ).toThrow("ta-lab-not-found");
      expect(service.list(ta, lab.id)).toEqual({ items: [] });
      expect(() => service.read(ta, lab.id, submissionId)).toThrow(
        "review-not-found",
      );
      const claim = queue.claim(0, 1000);
      if (!claim) throw new Error("Missing queued submission");
      queue.complete(claim, { verdict: "AC", tests: [] });
      expect(service.read(ta, lab.id, submissionId)).toMatchObject({
        source,
        items: [{ required: true }],
      });
      expect(
        service.submit(ta, lab.id, submissionId, constraint.id, {
          decision: "dismiss",
          reason,
        }),
      ).toMatchObject({ review: { verdict: "pass", evidence: [], reason } });
    } finally {
      queue.close();
    }
  });
});
