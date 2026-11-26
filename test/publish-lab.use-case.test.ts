import { expect, it } from "vitest";

import { PublishLabUseCase } from "../backend/src/application/labs/publish-lab.use-case.js";
import { InMemoryLabRepository } from "../backend/src/infrastructure/persistence/in-memory-lab.repository.js";

it("protects the first audit timestamp from mutations by the clock and caller", () => {
  const clock = new Date("2026-11-27T10:00:00Z");
  const repository = new InMemoryLabRepository([
    {
      id: "lab-a",
      classId: "class-a",
      title: "A lab",
      deadline: new Date("2026-11-27T09:00:00Z"),
      pendingReviewCount: 0,
      publishedAt: null,
      publishedBy: null,
    },
  ]);
  repository.assignTaToClass("first", "class-a");
  repository.assignTaToClass("second", "class-a");
  const service = new PublishLabUseCase(repository, () => clock);

  const first = service.publish({ id: "first", role: "ta" }, "lab-a");
  clock.setUTCHours(11);
  first.publishedAt.setUTCHours(12);

  expect(service.publish({ id: "second", role: "ta" }, "lab-a")).toEqual({
    publishedAt: new Date("2026-11-27T10:00:00Z"),
    publishedBy: "first",
  });
});
