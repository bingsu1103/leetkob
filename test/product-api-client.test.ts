import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "../frontend/src/api.js";

const admin = "admin:fixture-admin";
const ta = "ta:fixture-reviewer";
const student = "student:fixture-student";
const emptyPage = { items: [], nextCursor: null };
const seenAt = "2026-12-01T00:00:00.000Z";
const deadline = "2026-12-03T00:00:00.000Z";

interface Exchange {
  path: string;
  call: () => Promise<unknown>;
  method?: "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  key?: string;
  response?: unknown;
  noContent?: boolean;
}

async function expectExchanges(token: string, exchanges: Exchange[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  for (const { call, response = emptyPage, noContent } of exchanges) {
    fetch.mockResolvedValueOnce(
      noContent ? new Response(null, { status: 204 }) : Response.json(response),
    );
    await expect(call()).resolves.toEqual(noContent ? undefined : response);
  }

  expect(fetch).toHaveBeenCalledTimes(exchanges.length);
  for (const [index, exchange] of exchanges.entries()) {
    const call = fetch.mock.calls[index];
    if (!call) throw new Error("Expected a client request");
    const [path, init] = call;
    expect(path).toBe(exchange.path);
    expect(init?.method).toBe(exchange.method ?? "GET");
    expect(init?.credentials ?? "same-origin").toBe("same-origin");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      ...(token && { authorization: `Bearer ${token}` }),
      ...(exchange.body !== undefined && {
        "content-type": "application/json",
      }),
      ...(exchange.key && { "idempotency-key": exchange.key }),
    });
    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    expect(body).toEqual(exchange.body);
  }
}

function problem(status: number, slug: string) {
  return Response.json(
    { type: `https://leetkob.example/problems/${slug}`, status },
    { status, headers: { "Content-Type": "application/problem+json" } },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("product API client", () => {
  it("activates, signs in, reads, and ends a cookie session without a bearer or explicit cookie header", async () => {
    const password = "synthetic-browser-passphrase";
    const profile = {
      id: "account-fixture",
      role: "student",
      displayName: "Sinh viên mẫu",
      expiresAt: "2026-12-01T08:00:00.000Z",
    };
    await expectExchanges("", [
      {
        path: "/auth/activate",
        method: "POST",
        body: { code: "fixture-activation", password },
        noContent: true,
        call: () => api.activateAccount("fixture-activation", password),
      },
      {
        path: "/auth/sessions",
        method: "POST",
        body: { username: "student-fixture", password },
        response: profile,
        call: () => api.startSession("student-fixture", password),
      },
      {
        path: "/auth/session",
        response: profile,
        call: () => api.readSession(new AbortController().signal),
      },
      {
        path: "/auth/session",
        method: "DELETE",
        noContent: true,
        call: () => api.endSession(),
      },
    ]);
  });

  it("keeps bearer account administration scoped to the account and opaque cursor", async () => {
    const body = {
      username: "student-fixture",
      role: "student",
      displayName: "Sinh viên mẫu",
    } as const;
    const account = {
      ...body,
      id: "account/one",
      active: true,
      activated: false,
    };
    const change = { active: false, role: "ta" } as const;
    await expectExchanges(admin, [
      { path: "/admin/accounts", call: () => api.listAccounts(admin, null) },
      {
        path: "/admin/accounts?cursor=page%2Ftwo",
        response: { items: [account], nextCursor: null },
        call: () => api.listAccounts(admin, "page/two"),
      },
      {
        path: "/admin/accounts",
        method: "POST",
        body,
        response: {
          account,
          activationCode: "fixture-activation",
          expiresAt: deadline,
        },
        call: () => api.addAccount(admin, body),
      },
      {
        path: "/admin/accounts/account%2Fone",
        method: "PATCH",
        body: change,
        response: { ...account, ...change },
        call: () => api.changeAccount(admin, "account/one", change),
      },
      {
        path: "/admin/accounts/account%2Fone/legacy-identity",
        method: "PUT",
        body: { legacyId: "fixture-legacy-ta" },
        noContent: true,
        call: () =>
          api.linkLegacyAccount(admin, "account/one", "fixture-legacy-ta"),
      },
      {
        path: "/admin/accounts/account%2Fone/revoke-sessions",
        method: "POST",
        noContent: true,
        call: () => api.revokeAccountSessions(admin, "account/one"),
      },
    ]);
  });

  it("administrates classes and terms with explicit role-specific roster routes", async () => {
    const term = { id: "term/one", name: "HK 1", status: "active" };
    const classroom = {
      id: "cpp/class",
      name: "C++ mẫu",
      termId: term.id,
      status: "active",
    };
    await expectExchanges(admin, [
      { path: "/admin/terms", call: () => api.listTerms(admin) },
      {
        path: "/admin/terms",
        method: "POST",
        body: { name: "HK 1" },
        response: term,
        call: () => api.createTerm(admin, "HK 1"),
      },
      {
        path: "/admin/terms/term%2Fone",
        method: "PATCH",
        body: { status: "archived" },
        response: { ...term, status: "archived" },
        call: () => api.editTerm(admin, "term/one", "archived"),
      },
      {
        path: "/classes?termId=term%2Fone&cursor=cpp%2Fsecond",
        response: { items: [classroom], nextCursor: null },
        call: () => api.listClasses(admin, "term/one", undefined, "cpp/second"),
      },
      {
        path: "/admin/classes",
        method: "POST",
        body: { termId: "term/one", name: "C++ mẫu" },
        response: classroom,
        call: () => api.createClass(admin, "term/one", "C++ mẫu"),
      },
      {
        path: "/classes/cpp%2Fclass",
        response: classroom,
        call: () => api.readClass(admin, "cpp/class"),
      },
      {
        path: "/admin/classes/cpp%2Fclass",
        method: "PATCH",
        body: { status: "archived" },
        response: { ...classroom, status: "archived" },
        call: () => api.editClass(admin, "cpp/class", { status: "archived" }),
      },
      {
        path: "/admin/classes/cpp%2Fclass/ta/staff%2Fone",
        method: "PUT",
        noContent: true,
        call: () =>
          api.editClassMember(admin, "cpp/class", "staff/one", "ta", true),
      },
    ]);
  });

  it("previews roster CSV and confirms by preview ID using an enrolled TA's credentials", async () => {
    const csv = "username\nfixture-student\n";
    await expectExchanges(ta, [
      {
        path: "/classes/cpp%2Fclass/members?cursor=page%2Ftwo",
        call: () => api.classMembers(ta, "cpp/class", undefined, "page/two"),
      },
      {
        path: "/classes/cpp%2Fclass/roster-imports/preview",
        method: "POST",
        body: { csv },
        response: {
          previewId: "preview/one",
          rows: [
            {
              line: 2,
              username: "fixture-student",
              status: "ready",
              blocking: false,
            },
          ],
        },
        call: () => api.previewRoster(ta, "cpp/class", csv),
      },
      {
        path: "/classes/cpp%2Fclass/roster-imports/preview%2Fone/commit",
        method: "POST",
        response: { inserted: 1, skipped: 0 },
        call: () => api.commitRoster(ta, "cpp/class", "preview/one"),
      },
      {
        path: "/classes/cpp%2Fclass/students/student%2Fone",
        method: "DELETE",
        noContent: true,
        call: () =>
          api.editClassMember(ta, "cpp/class", "student/one", "student", false),
      },
    ]);
  });

  it("preserves draft definition, template, version, and catalog filters", async () => {
    const definition: api.NewLab = {
      title: "Bài echo",
      statement: "In lại số nguyên.",
      deadline,
      tests: [{ input: "9\n", expectedOutput: "9\n" }],
      constraints: [{ id: "C1", text: "Dùng một hàm nhập số", deduction: 1 }],
      outputComparison: "exact",
    };
    const draft = {
      id: "draft/one",
      classId: "cpp/class",
      version: 4,
      definition,
      openedLabId: null,
    };
    const template = {
      id: "template/one",
      title: definition.title,
      classId: draft.classId,
      definition,
    };
    await expectExchanges(ta, [
      {
        path: "/classes/cpp%2Fclass/labs?q=B%C3%A0i+echo&status=draft&cursor=page%2Ftwo",
        call: () =>
          api.listLabs(ta, "cpp/class", {
            q: "Bài echo",
            status: "draft",
            cursor: "page/two",
          }),
      },
      {
        path: "/me/labs?status=open",
        call: () => api.listLabs(ta, null, { status: "open" }),
      },
      { path: "/me/labs", call: () => api.listLabs(ta, null, {}) },
      {
        path: "/lab-drafts/draft%2Fone",
        response: draft,
        call: () => api.readDraft(ta, "draft/one"),
      },
      {
        path: "/classes/cpp%2Fclass/lab-drafts",
        method: "POST",
        body: { definition },
        response: draft,
        call: () => api.createDraft(ta, "cpp/class", { definition }),
      },
      {
        path: "/classes/cpp%2Fclass/lab-drafts",
        method: "POST",
        body: { templateId: "template/one" },
        response: draft,
        call: () =>
          api.createDraft(ta, "cpp/class", { templateId: "template/one" }),
      },
      {
        path: "/lab-drafts/draft%2Fone",
        method: "PATCH",
        body: { expectedVersion: 4, definition },
        response: { ...draft, version: 5 },
        call: () => api.saveDraft(ta, "draft/one", 4, definition),
      },
      {
        path: "/lab-drafts/draft%2Fone/student-preview",
        response: {
          id: draft.id,
          title: definition.title,
          statement: definition.statement,
          deadline,
          constraints: definition.constraints,
          publishedAt: null,
        },
        call: () => api.previewDraft(ta, "draft/one"),
      },
      {
        path: "/lab-drafts/draft%2Fone/open",
        method: "POST",
        body: { expectedVersion: 5 },
        response: { id: "lab/one" },
        call: () => api.openDraft(ta, "draft/one", 5),
      },
      {
        path: "/lab-templates?q=B%C3%A0i%20echo",
        response: { items: [template], nextCursor: null },
        call: () => api.listLabTemplates(ta, "Bài echo"),
      },
      {
        path: "/lab-templates",
        method: "POST",
        body: { draftId: "draft/one" },
        response: template,
        call: () => api.addLabTemplate(ta, { draftId: "draft/one" }),
      },
    ]);
  });

  it("uses the same draft and encoded receipt paths for preflight start and status", async () => {
    const input: api.PreflightInput = {
      draftVersion: 4,
      referenceSource: "int main() { return 0; }",
      incorrectSamples: [
        { label: "Sai một giá trị", source: "int main() { return 1; }" },
      ],
    };
    const result: api.PreflightResult = {
      status: "completed",
      draftVersion: 4,
      stale: false,
      referenceVerdicts: { verdict: "AC", tests: [{ test: 1, verdict: "AC" }] },
      samples: [
        {
          label: "Sai một giá trị",
          verdict: "WA",
          tests: [{ test: 1, verdict: "WA" }],
        },
      ],
      warnings: [],
    };
    await expectExchanges(ta, [
      {
        path: "/lab-drafts/draft%2Fone/preflight-runs",
        method: "POST",
        key: "preflight-fixture-4",
        body: input,
        response: { id: "run/1", status: "queued" },
        call: () =>
          api.startPreflight(ta, "draft/one", "preflight-fixture-4", input),
      },
      {
        path: "/lab-drafts/draft%2Fone/preflight-runs/run%2F1",
        response: result,
        call: () =>
          api.readPreflight(
            ta,
            "draft/one",
            "run/1",
            new AbortController().signal,
          ),
      },
    ]);
  });

  it("loads submission history from the server with compound filters and intact receipt cursors", async () => {
    const result = {
      items: [
        {
          id: "submission/2",
          labId: "lab/one",
          title: "Echo",
          submittedAt: seenAt,
          verdict: "WA",
          status: "judged",
          isCounted: true,
        },
      ],
      nextCursor: null,
    };
    await expectExchanges("", [
      {
        path: "/me/submissions",
        response: result,
        call: () => api.listMySubmissions(""),
      },
      {
        path: "/me/submissions?classId=cpp%2Fclass&labId=lab%2Fone&cursor=submission%2F2",
        call: () =>
          api.listMySubmissions("", {
            classId: "cpp/class",
            labId: "lab/one",
            cursor: "submission/2",
          }),
      },
      {
        path: "/labs/lab%2Fone/my-submissions",
        response: result,
        call: () => api.listLabSubmissions("", "lab/one"),
      },
      {
        path: "/labs/lab%2Fone/my-submissions?cursor=submission%2F2",
        call: () => api.listLabSubmissions("", "lab/one", "submission/2"),
      },
    ]);
  });

  it("loads staff worklists and sends assignment and decision versions intact", async () => {
    const decision = {
      decision: "confirm",
      reason: "Dòng 2",
      lines: [2],
    } as const;
    const body = {
      decision: decision.decision,
      reason: decision.reason,
      lines: [...decision.lines],
    };
    const assignment = { assigneeId: null, expectedVersion: 3 };
    const constraint = {
      id: "C/1",
      text: "Dùng một hàm nhập số",
      deduction: 1,
    };
    await expectExchanges(ta, [
      {
        path: "/me/ta-dashboard",
        response: { classes: [], upcomingLabs: [], countsByLab: [] },
        call: () => api.readTaDashboard(ta),
      },
      {
        path: "/me/review-tasks?classId=cpp%2Fclass&state=unsure&cursor=page%2Ftwo",
        call: () =>
          api.listReviewTasks(ta, {
            classId: "cpp/class",
            state: "unsure",
            cursor: "page/two",
          }),
      },
      { path: "/me/review-tasks", call: () => api.listReviewTasks(ta) },
      {
        path: "/labs/lab%2Fone/submission-overview?verdict=WA&cursor=page%2Ftwo",
        response: {
          ...emptyPage,
          roster: { total: 2, submitted: 1, missing: 1 },
        },
        call: () =>
          api.readLabSubmissionOverview(ta, "lab/one", {
            verdict: "WA",
            cursor: "page/two",
          }),
      },
      {
        path: "/labs/lab%2Fone/submission-overview",
        response: {
          ...emptyPage,
          roster: { total: 2, submitted: 1, missing: 1 },
        },
        call: () => api.readLabSubmissionOverview(ta, "lab/one"),
      },
      {
        path: "/labs/lab%2Fone/review-assignments/submission%2F2/C%2F1",
        method: "PUT",
        body: assignment,
        response: {
          submissionId: "submission/2",
          constraintId: "C/1",
          assigneeId: null,
          version: 4,
        },
        call: () =>
          api.assignReview(ta, "lab/one", "submission/2", "C/1", null, 3),
      },
      {
        path: "/labs/lab%2Fone/reviews/submission%2F2/C%2F1/decision",
        method: "PUT",
        body: { ...body, expectedVersion: 4 },
        response: {
          submissionId: "submission/2",
          constraint,
          verdict: "violation",
          evidence: [{ line: 2, text: "return 0;" }],
          method: "hard-rule",
          required: true,
        },
        call: () =>
          api.decideVersionedReview(
            ta,
            "lab/one",
            { submissionId: "submission/2", constraint },
            body,
            4,
          ),
      },
      {
        path: "/labs/lab%2Fone/publication-readiness",
        response: {
          classId: "cpp/class",
          deadline,
          countedPendingJudge: 1,
          pendingReviews: 0,
          pendingRechecks: 0,
          canPublish: false,
          publishedAt: null,
        },
        call: () => api.readPublicationReadiness("lab/one", ta),
      },
    ]);
  });

  it("reads rubric revisions and submits a bounded change with its expected version", async () => {
    const change = {
      expectedVersion: 2,
      reason: "Làm rõ tiêu chí",
      changes: [{ constraintId: "C1", deduction: 1 }],
    };
    const updated = {
      labId: "lab/one",
      version: 3,
      changedAt: seenAt,
      reason: change.reason,
      constraints: [{ id: "C1", text: "Dùng một hàm nhập số", deduction: 1 }],
    };
    await expectExchanges(ta, [
      {
        path: "/labs/lab%2Fone/rubric-revisions",
        response: { items: [updated] },
        call: () => api.listRubricRevisions(ta, "lab/one"),
      },
      {
        path: "/labs/lab%2Fone/rubric",
        method: "PATCH",
        body: change,
        response: updated,
        call: () => api.reviseRubric(ta, "lab/one", change),
      },
    ]);
  });

  it("keeps grade filters distinct from CSV downloads and preserves CSV bytes", async () => {
    await expectExchanges(student, [
      { path: "/me/grades", call: () => api.listMyGrades(student) },
      {
        path: "/me/grades?classId=cpp%2Fclass&cursor=page%2Ftwo",
        call: () => api.listMyGrades(student, "cpp/class", "page/two"),
      },
    ]);
    await expectExchanges(ta, [
      {
        path: "/classes/cpp%2Fclass/gradebook",
        call: () => api.listGradebook(ta, "cpp/class"),
      },
      {
        path: "/classes/cpp%2Fclass/gradebook?labId=lab%2Fone&cursor=page%2Ftwo",
        call: () => api.listGradebook(ta, "cpp/class", "lab/one", "page/two"),
      },
    ]);
    const csv = "student,score\r\nfixture,10\r\n";
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response(csv, { headers: { "Content-Type": "text/csv" } }),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(
      (await api.downloadGradebook(ta, "cpp/class")).text(),
    ).resolves.toBe(csv);
    const blob = await api.downloadGradebook(ta, "cpp/class", "lab/one");
    expect(blob.type).toBe("text/csv");
    expect(await blob.text()).toBe(csv);
    expect(
      fetch.mock.calls.map(([path, init]) => [
        path,
        init?.method,
        init?.headers,
      ]),
    ).toEqual([
      [
        "/classes/cpp%2Fclass/gradebook.csv",
        "GET",
        { Authorization: `Bearer ${ta}` },
      ],
      [
        "/classes/cpp%2Fclass/gradebook.csv?labId=lab%2Fone",
        "GET",
        { Authorization: `Bearer ${ta}` },
      ],
    ]);
  });

  it("files an appeal for a specific deduction and resolves it with a revision guard", async () => {
    const appeal = {
      id: "appeal/1",
      submissionId: "submission/2",
      constraintId: "C/1",
      classId: "cpp/class",
      labId: "lab/one",
      studentId: "fixture-student",
      deduction: {
        constraint: "C/1",
        description: "Dùng một hàm nhập số",
        deduction: 1,
        evidence: [],
        reason: "Chưa có hàm nhập",
      },
      reason: "Lời gọi nằm ở dòng 2",
      state: "pending",
      version: 1,
      filedAt: seenAt,
      appealDeadline: deadline,
      decision: null,
    };
    await expectExchanges(student, [
      { path: "/me/appeals", call: () => api.listAppeals(student) },
      {
        path: "/submissions/submission%2F2/deductions/C%2F1/appeals",
        method: "POST",
        body: { reason: "Lời gọi nằm ở dòng 2" },
        response: appeal,
        call: () =>
          api.fileAppeal(
            student,
            "submission/2",
            "C/1",
            "Lời gọi nằm ở dòng 2",
          ),
      },
      {
        path: "/appeals/appeal%2F1",
        response: appeal,
        call: () => api.readAppeal(student, "appeal/1"),
      },
    ]);
    await expectExchanges(ta, [
      {
        path: "/classes/cpp%2Fclass/appeals?cursor=page%2Ftwo",
        call: () => api.listAppeals(ta, "cpp/class", "page/two"),
      },
      {
        path: "/appeals/appeal%2F1/decision",
        method: "PUT",
        body: {
          expectedVersion: 1,
          decision: "accepted",
          reason: "Đã kiểm tra hàm nhập",
        },
        response: {
          ...appeal,
          state: "accepted",
          version: 2,
          decision: {
            reason: "Đã kiểm tra hàm nhập",
            previousScore: 9,
            score: 10,
            gradeRevision: 2,
          },
        },
        call: () =>
          api.resolveAppeal(
            ta,
            "appeal/1",
            1,
            "accepted",
            "Đã kiểm tra hàm nhập",
          ),
      },
    ]);
  });

  it("keeps the unread boolean, read mutation and calendar range encoded separately", async () => {
    const notification = {
      id: "notice/1",
      kind: "lab.published",
      createdAt: seenAt,
      readAt: null,
      target: {
        kind: "grade",
        classId: "cpp/class",
        labId: "lab/one",
        submissionId: "submission/2",
      },
    };
    const calendar = { from: seenAt, to: deadline };
    await expectExchanges("", [
      {
        path: "/me/notifications?unread=false",
        response: { items: [notification], nextCursor: null, unreadCount: 1 },
        call: () => api.listNotifications("", false),
      },
      {
        path: "/me/notifications?unread=true&cursor=page%2Ftwo",
        response: { ...emptyPage, unreadCount: 1 },
        call: () => api.listNotifications("", true, "page/two"),
      },
      {
        path: "/me/notifications/notice%2F1/read",
        method: "PUT",
        response: { ...notification, readAt: seenAt },
        call: () => api.markNotificationRead("", "notice/1"),
      },
      {
        path: "/me/calendar?from=2026-12-01T00%3A00%3A00.000Z&to=2026-12-03T00%3A00%3A00.000Z",
        response: { items: [] },
        call: () => api.readCalendar("", calendar),
      },
      {
        path: "/me/calendar?from=2026-12-01T00%3A00%3A00.000Z&to=2026-12-03T00%3A00%3A00.000Z&classId=cpp%2Fclass",
        response: {
          items: [
            {
              id: "deadline-fixture",
              kind: "lab-deadline",
              dueAt: deadline,
              classId: "cpp/class",
              labId: "lab/one",
              title: "Echo",
            },
          ],
        },
        call: () => api.readCalendar("", { ...calendar, classId: "cpp/class" }),
      },
    ]);
  });

  it("requests approved operations datasets and trace filters without sending a payload", async () => {
    await expectExchanges(admin, [
      {
        path: "/ops/overview",
        response: {
          observedAt: seenAt,
          queueDepth: 0,
          oldestQueuedMs: null,
          workers: [],
          retries: 0,
          judgeErrors: 0,
          providerSpend: 0,
          alerts: [],
        },
        call: () => api.readOperations(admin),
      },
      {
        path: "/ops/labs/lab%2Fone/budget",
        response: { reserved: 0, spent: 0, cap: 0.5, unsureByReason: {} },
        call: () => api.readOperationsBudget(admin, "lab/one"),
      },
      ...(["load", "eval", "recovery"] as const).map((kind) => ({
        path: `/ops/reports/${kind}`,
        response: { items: [] },
        call: () => api.readOperationReports(admin, kind),
      })),
      {
        path: "/ops/events",
        response: { items: [] },
        call: () => api.readOperationEvents(admin),
      },
      {
        path: "/ops/events?traceId=trace%2Fone",
        response: {
          items: [
            {
              occurredAt: seenAt,
              kind: "judge.completed",
              traceId: "trace/one",
              requestId: null,
              durationMs: 112,
            },
          ],
        },
        call: () => api.readOperationEvents(admin, "trace/one"),
      },
    ]);
  });

  it("returns version conflicts to the caller without repeating a stale mutation", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(problem(409, "stale-review")),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(
      api.assignReview(ta, "lab/one", "submission/2", "C1", "fixture-ta", 4),
    ).rejects.toMatchObject({
      status: 409,
      message:
        "Mục duyệt đã đổi. Hãy kiểm tra quyết định mới trước khi lưu lại.",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("passes external cancellations to fetch and classifies a deadline separately", async () => {
    const cancellation = new DOMException("Page changed", "AbortError");
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      (_path: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(cancellation), {
            once: true,
          });
        }),
    );
    const pending = api.readTaDashboard(ta, controller.signal);
    controller.abort();
    await expect(pending).rejects.toBe(cancellation);

    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    vi.stubGlobal("fetch", () =>
      Promise.reject(new DOMException("Deadline reached", "TimeoutError")),
    );
    await expect(api.readOperations(admin)).rejects.toMatchObject({
      status: 0,
      message: "Máy chủ chưa phản hồi. Hãy thử lại.",
    });
  });
});
