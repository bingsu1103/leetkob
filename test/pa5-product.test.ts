import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { SqliteLabRepository } from "../backend/src/labs/infrastructure/sqlite-lab.repository.js";
import { SqliteSubmissionQueue } from "../backend/src/submissions/infrastructure/sqlite-submission-queue.adapter.js";
import { buildApp } from "./helpers/app.js";

const lab = {
  title: "Sort a pair",
  statement: "Print the two inputs in ascending order.",
  deadline: "2099-01-02T00:00:00.000Z",
  tests: [{ input: "2 1", expectedOutput: "1 2" }],
  constraints: [
    { id: "no-sort", text: "Do not call `std::sort`.", deduction: 2 },
    { id: "in-place", text: "Sort in place.", deduction: 3 },
  ],
};

it("PA5 C2 keeps appeals private and revises only the accepted deduction after Publish", async () => {
  const directory = mkdtempSync(join(tmpdir(), "leetkob-pa5-"));
  const database = join(directory, "judge.sqlite");
  const store = new SqliteLabRepository(database);
  const queue = new SqliteSubmissionQueue(database);
  let now = new Date("2099-01-01T00:00:00Z");
  store.assignTaToClass("staff", "course");
  store.enrollStudent("first", "course");
  store.enrollStudent("second", "course");
  const app = buildApp({
    store,
    queue,
    reviews: queue.reviews,
    classDatabasePath: database,
    now: () => now,
  });
  const ta = "ta:staff";
  const owner = "student:first";
  const peer = "student:second";

  async function request(
    actor: string,
    method: "GET" | "POST" | "PUT",
    url: string,
    status: number,
    payload?: unknown,
  ) {
    const response = await app.inject({
      url,
      method,
      headers: {
        authorization: `Bearer ${actor}`,
        "Idempotency-Key": url.endsWith("/submissions") ? "attempt" : undefined,
      },
      payload,
    });
    expect(response.statusCode, `${method} ${url}: ${response.body}`).toBe(
      status,
    );
    if (status >= 400)
      expect(response.headers["content-type"]).toContain(
        "application/problem+json",
      );
    return response;
  }

  try {
    const created = await request(ta, "POST", "/classes/course/labs", 201, lab);
    const path = `/labs/${created.json<{ id: string }>().id}`;
    async function submit(actor: string, source: string) {
      const receipt = await request(actor, "POST", `${path}/submissions`, 202, {
        source,
      });
      expect(receipt.json()).toMatchObject({ status: "queued" });
      const { id } = receipt.json<{ id: string }>();
      const claim = queue.claim(now.getTime(), 60000);
      if (!claim) throw new Error("Expected a queued submission");
      expect(claim).toMatchObject({
        id,
        tests: lab.tests,
        constraints: lab.constraints,
      });
      return claim;
    }
    const line = "  std::sort(a, a + 2);";
    const first = await submit(
      owner,
      [
        "#include <algorithm>",
        "#include <iostream>",
        "int main() {",
        "  int a[2]; std::cin >> a[0] >> a[1];",
        line,
        "  std::cout << a[0] << ' ' << a[1];",
        "}",
      ].join("\n"),
    );
    queue.complete(first, { verdict: "AC", tests: [{ verdict: "AC" }] }, [
      {
        constraint: "no-sort",
        method: "hard-rule",
        verdict: "violation",
        evidence: [{ line: 5, text: line }],
      },
      {
        constraint: "in-place",
        method: "model-off",
        verdict: "unsure",
        evidence: [],
      },
    ]);
    const second = await submit(peer, "int main() {}");
    queue.complete(second, { verdict: "WA", tests: [{ verdict: "WA" }] });
    for (const [actor, id, verdict] of [
      [owner, first.id, "AC"],
      [peer, second.id, "WA"],
    ] as const) {
      expect(
        (await request(actor, "GET", `/submissions/${id}`, 200)).json(),
      ).toEqual({
        id,
        status: "judged",
        result: { verdict, tests: [{ verdict }] },
      });
    }

    now = new Date(lab.deadline);
    const publish = (status: number) =>
      request(ta, "POST", `${path}/publish`, status);
    expect((await publish(409)).json()).toMatchObject({
      pendingReviewCount: 2,
    });
    for (const rule of lab.constraints) {
      await request(ta, "PUT", `${path}/reviews/${first.id}/${rule.id}`, 200, {
        decision: "confirm",
        reason: "Review of the sorting call.",
        lines: [5],
      });
    }
    const submission = `/submissions/${first.id}`;
    const appeal = (
      actor: string,
      rule: string,
      reason: string,
      status: number,
    ) =>
      request(
        actor,
        "POST",
        `${submission}/deductions/${rule}/appeals`,
        status,
        { reason },
      );
    const hidden = {
      status: 404,
      type: "https://leetkob.example/problems/appeal-not-found",
    };
    const challenge = "Is sorting two elements exempt?";
    expect(
      (await appeal(owner, "no-sort", challenge, 404)).json(),
    ).toMatchObject(hidden);
    expect((await publish(200)).json()).toMatchObject({
      status: "published",
      publishedBy: "staff",
    });
    expect(
      (await appeal(peer, "no-sort", challenge, 404)).json(),
    ).toMatchObject(hidden);

    const grade = async () =>
      (await request(owner, "GET", `${submission}/grade`, 200)).json<{
        score: number;
        deductions: unknown[];
      }>();
    const original = await grade();
    expect(original.score).toBe(5);
    expect(original.deductions).toHaveLength(2);
    for (const { id, deduction } of lab.constraints) {
      expect(original.deductions).toContainEqual(
        expect.objectContaining({ constraint: id, deduction }),
      );
    }

    async function decideAppeal(
      rule: string,
      reason: string,
      decision: "accepted" | "rejected",
      explanation: string,
      score: number,
    ) {
      const filed = await appeal(owner, rule, reason, 201);
      expect(filed.json()).toMatchObject({ state: "pending", version: 1 });
      const { id } = filed.json<{ id: string }>();
      now = new Date(now.getTime() + 60_000);
      await request(ta, "PUT", `/appeals/${id}/decision`, 200, {
        decision,
        reason: explanation,
        expectedVersion: 1,
      });
      const resolved = (
        await request(owner, "GET", `/appeals/${id}`, 200)
      ).json();
      expect(resolved).toMatchObject({
        constraintId: rule,
        state: decision,
        reason,
        decision: {
          decidedBy: "staff",
          decidedAt: now.toISOString(),
          reason: explanation,
          previousScore: 5,
          score,
        },
      });
      return { id, resolved };
    }

    const rejected = await decideAppeal(
      "no-sort",
      challenge,
      "rejected",
      "The ban applies to all input sizes.",
      5,
    );
    expect(await grade()).toEqual(original);
    expect((await appeal(owner, "no-sort", challenge, 201)).json()).toEqual(
      rejected.resolved,
    );
    expect(
      (await appeal(owner, "no-sort", "Please reopen.", 409)).json(),
    ).toMatchObject({
      status: 409,
      type: "https://leetkob.example/problems/appeal-conflict",
    });
    const reason = "The input array is sorted in place.";
    const accepted = await decideAppeal(
      "in-place",
      "No copy is made.",
      "accepted",
      reason,
      8,
    );
    expect(await grade()).toMatchObject({
      score: 8,
      deductions: [{ constraint: "no-sort", deduction: 2 }],
    });
    expect(
      (await request(owner, "GET", "/me/grades", 200)).json(),
    ).toMatchObject({
      items: [
        {
          submissionId: first.id,
          appeals: { "no-sort": rejected.id, "in-place": accepted.id },
          history: [
            { revision: 1, score: 5 },
            {
              revision: 2,
              previousScore: 5,
              score: 8,
              reason,
              decidedAt: now.toISOString(),
            },
          ],
        },
      ],
    });
    expect(
      (await request(peer, "GET", "/me/appeals", 200)).json(),
    ).toMatchObject({ items: [] });
  } finally {
    await app.close();
    queue.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
