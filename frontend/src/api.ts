export interface OperationsOverview {
  generation?: string | number;
  observedAt: string;
  queueDepth: number;
  oldestQueuedMs: number | null;
  workers: { id: string; lastSeen: string; active: boolean }[];
  retries: number;
  judgeErrors: number;
  providerSpend: number;
  alerts: string[];
}

export interface OperationsBudget {
  reserved: number;
  spent: number;
  cap: number;
  unsureByReason: Record<string, number>;
}

export interface OperationEvent {
  occurredAt: string;
  kind: string;
  traceId: string;
  requestId: string | null;
  durationMs: number | null;
  attributes?: {
    constraint?: string;
    outcome?: string;
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
  };
}

interface RequestTotals {
  total: number;
  clientErrors: number;
  serverErrors: number;
}

export interface OperationsMetrics {
  from: string;
  to: string;
  requests: RequestTotals & {
    perMinute: (RequestTotals & { minute: string })[];
  };
  judging: {
    completed: number;
    failed: number;
    p50Ms: number | null;
    p95Ms: number | null;
  };
  model: {
    calls: number;
    errors: number;
    timeouts: number;
    budgetExhausted: number;
    p50Ms: number | null;
    p95Ms: number | null;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    models: string[];
  };
  semantic: { decisions: number; unsure: number; unsureRate: number | null };
  labs: {
    labId: string;
    accepted: number;
    students: number;
    final: number;
    duplicateSubmissions: number;
    duplicateFinals: number;
    reclaims: number;
    firstAcceptedAt: string;
    lastAcceptedAt: string;
    lastCompletedAt: string | null;
    drainMs: number | null;
    modelSubmissions: number;
    modelCalls: number;
    runCostUsd: number;
    spent: number;
    reserved: number;
    cap: number;
  }[];
}

export interface OperationAlerts {
  slo: {
    objective: number;
    verdictWithinMs: number;
    accepted: number;
    met: number;
    ratio: number | null;
  };
  items: {
    id: number;
    firedAt: string;
    resolvedAt: string | null;
    accepted: number;
    met: number;
    traceIds: string[];
  }[];
}

interface IdentifiedReport {
  id?: string;
}

export interface LoadOperationReport extends IdentifiedReport {
  commit: string;
  environment: {
    observedAt?: string;
    workingTreeDirty?: boolean;
    platform?: string;
    architecture?: string;
    node?: string;
    cpu?: string | null;
    cpuCount?: number;
    memoryBytes?: number;
    sandboxImage?: string;
    sandboxImageId?: string;
    workerCount?: number;
    leaseMs?: number;
    modelOff?: boolean;
    restartWorker?: boolean;
  };
  attempted: number;
  accepted: number;
  distinctReceipts: number;
  completed: number;
  p95AcceptMs?: number | null;
  p95QueueMs?: number | null;
  p95JudgeMs?: number | null;
  retryCount: number;
  finalVerdicts: Record<string, number>;
  passed: boolean;
}

export interface EvaluationMetrics {
  pairs: number;
  violationLabels: number;
  wrongful: number;
  caught: number;
  recall: number;
  unsure: number;
  unsureRate: number;
}

interface EvaluationRun {
  runAt: string;
  metrics: EvaluationMetrics | null;
  exitCode: number;
  cost: { modelCalls: number; costUsd: number } | null;
  failure?: string;
}

export interface EvaluationOperationReport
  extends EvaluationRun,
    IdentifiedReport {
  commit: string;
  checkerVersion: string;
  dataset: string;
  repeatSummary?: {
    runs: EvaluationRun[];
    changedPairs: number | null;
    recallRange: { min: number; max: number } | null;
    unsureRateRange: { min: number; max: number } | null;
  };
}

export interface RecoveryOperationReport extends IdentifiedReport {
  backupAt: string;
  restoreCheckedAt?: string | null;
  integrity: "ok" | "invalid-manifest" | "failed" | null;
  migrationVersion: number | null;
  sampleChecks: {
    classes: number | null;
    submissions: number | null;
    gradeRevisions: number | null;
    appeals: number | null;
  } | null;
}

export interface OperationReportMap {
  load: LoadOperationReport;
  eval: EvaluationOperationReport;
  recovery: RecoveryOperationReport;
}

export type Verdict = "AC" | "WA" | "TLE" | "MLE" | "RE";

export type Role = "ta" | "student" | "admin";
export interface SessionProfile {
  id: string;
  role: Role;
  displayName: string;
  expiresAt: string;
}

export interface Account {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  active: boolean;
  activated: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export type Submission =
  | { id: string; status: "queued" | "running" }
  | {
      id: string;
      status: "judged";
      result: { verdict: Verdict | "CE"; tests: { verdict: Verdict }[] };
    };

export interface Constraint {
  id: string;
  text: string;
  deduction: number;
}

export type Difficulty = "easy" | "medium" | "hard";
export type DifficultyGroup = Difficulty | "unclassified";
export interface LabMetadata {
  difficulty?: Difficulty | undefined;
  topics?: string[] | undefined;
}
export interface Lab extends LabMetadata {
  id: string;
  title: string;
  statement: string;
  deadline: string;
  constraints: Constraint[];
  publishedAt: string | null;
}

export interface NewLab extends LabMetadata {
  title: string;
  statement: string;
  deadline: string;
  tests: { input: string; expectedOutput: string }[];
  constraints: Constraint[];
  outputComparison: "exact" | "ignore-trailing-whitespace";
}

export interface Evidence {
  line: number;
  text: string;
}

export interface ReviewItem {
  submissionId: string;
  version?: number;
  assigneeId?: string | null;
  constraint: Constraint;
  verdict: "pass" | "violation" | "unsure";
  evidence: Evidence[];
  method: "hard-rule" | "model" | "model-off" | "model-unavailable";
  reason?: string;
  required: boolean;
  review?: {
    verdict: "pass" | "violation";
    evidence: Evidence[];
    reason: string;
    reviewedBy: string;
  };
}

export interface ReviewDecision {
  decision: "confirm" | "dismiss";
  reason: string;
  lines?: number[];
}

export interface Grade {
  submissionId: string;
  score: number;
  deductions: {
    constraint: string;
    description: string;
    deduction: number;
    evidence: Evidence[];
    reason: string;
  }[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const problemMessages: Record<string, string> = {
  "authentication-required": "Mã truy cập không hợp lệ. Hãy đăng nhập lại.",
  "invalid-credentials": "Thông tin đăng nhập hoặc mã kích hoạt không hợp lệ.",
  "authentication-rate-limit": "Bạn đã thử nhiều lần. Hãy đợi rồi thử lại.",
  "invalid-account": "Kiểm tra tên đăng nhập, tên hiển thị và mật khẩu.",
  "account-conflict":
    "Tên đăng nhập đã tồn tại hoặc thay đổi này chưa áp dụng được.",
  "account-not-found": "Không tìm thấy tài khoản.",
  "invalid-class": "Kiểm tra tên lớp, học kỳ và bộ lọc.",
  "class-archived": "Lớp hoặc học kỳ đã lưu trữ.",
  "class-archive-pending":
    "Cần công bố điểm và chờ hết hạn khiếu nại trước khi lưu trữ.",
  "invalid-roster": "Dùng CSV UTF-8 có tiêu đề username và tối đa 1.000 dòng.",
  "roster-conflict": "Danh sách đã thay đổi hoặc còn lỗi. Hãy xem trước lại.",
  "roster-not-found": "Bản xem trước đã hết hạn hoặc không còn khả dụng.",
  "draft-not-found": "Không tìm thấy bản nháp trong lớp của bạn.",
  "draft-version-conflict":
    "Bản nháp đã thay đổi. Hãy mở lại để kiểm tra phiên bản mới.",
  "invalid-preflight": "Kiểm tra bản nháp, lời giải chuẩn và từng mẫu sai.",
  "preflight-limit": "Hãy đợi lượt kiểm định trước đó hoàn tất.",
  "stale-review":
    "Mục duyệt đã đổi. Hãy kiểm tra quyết định mới trước khi lưu lại.",
  "review-assignee-not-found":
    "Không tìm thấy trợ giảng được phép duyệt lớp này.",
  "rubric-version-conflict":
    "Ràng buộc đã có phiên bản mới. Hãy mở lại lịch sử.",
  "rubric-change-not-allowed":
    "Có thể làm rõ, giảm mức trừ hoặc gỡ ràng buộc hiện có.",
  "appeal-window-closed": "Đã hết hạn gửi khiếu nại cho khoản trừ này.",
  "appeal-conflict": "Khoản trừ này đã có khiếu nại hoặc đã được xử lý.",
  "stale-appeal": "Khiếu nại đã được cập nhật.",
  "ta-role-required": "Chỉ trợ giảng được làm việc này.",
  "student-role-required": "Chỉ sinh viên được làm việc này.",
  "lab-not-found": "Không tìm thấy lab này trong lớp của bạn.",
  "class-not-found": "Không tìm thấy lớp này trong các lớp bạn phụ trách.",
  "invalid-lab":
    "Lab chưa hợp lệ. Kiểm tra hạn nộp ở tương lai, test và mã ràng buộc không trùng.",
  "submission-deadline-not-reached":
    "Chưa hết hạn nộp nên chưa thể công bố điểm.",
  "invalid-submission": "Mã nguồn phải có nội dung và không quá 64 KiB.",
  "submissions-closed": "Lab đã hết hạn nộp hoặc đã công bố điểm.",
  "judging-unavailable": "Lab này chưa có test để chấm.",
  "idempotency-conflict": "Lần nộp này trùng khóa với bài khác. Hãy nộp lại.",
  "submission-not-found": "Không tìm thấy bài nộp này.",
  "review-not-found": "Không tìm thấy bài nộp này trong lab.",
  "invalid-review":
    "Quyết định chưa hợp lệ. Cần lý do, và dòng bằng chứng nếu xác nhận vi phạm.",
  "submission-limit":
    "Bạn đã nộp quá nhiều. Hãy đợi các lần nộp trước chấm xong, hoặc bạn đã dùng hết số lần nộp của lab.",
  "lab-limit": "Lớp này đã đạt số lab tối đa.",
  "reviews-closed": "Điểm đã công bố nên không thể sửa quyết định.",
};

function problemMessage(problem: unknown): string | undefined {
  if (typeof problem !== "object" || problem === null) return undefined;
  if (!("type" in problem) || typeof problem.type !== "string")
    return undefined;
  const slug = problem.type.slice(problem.type.lastIndexOf("/") + 1);
  if (
    slug === "reviews-pending" &&
    "pendingReviewCount" in problem &&
    typeof problem.pendingReviewCount === "number"
  )
    return `Còn ${problem.pendingReviewCount} mục chưa chấm xong hoặc chưa duyệt nên chưa thể công bố điểm.`;
  return problemMessages[slug];
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  key?: string;
  signal?: AbortSignal | undefined;
  timeoutMs?: number;
  responseMode?: "blob";
}

async function request<T>(
  path: string,
  token: string,
  {
    method = "GET",
    body,
    key,
    signal,
    timeoutMs = 10_000,
    responseMode,
  }: RequestOptions = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const accountId = token.startsWith("account:") ? token.slice(8) : undefined;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(accountId !== undefined
          ? { "X-Leetkob-Account": accountId }
          : token
            ? { Authorization: `Bearer ${token}` }
            : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(key === undefined ? {} : { "Idempotency-Key": key }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.ok && responseMode === "blob")
      return (await response.blob()) as T;
    if (response.ok)
      return response.status === 204
        ? (undefined as T)
        : ((await response.json()) as T);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(
      timeout.aborted
        ? "Máy chủ chưa phản hồi. Hãy thử lại."
        : "Không kết nối được với máy chủ.",
      0,
    );
  }
  const problem: unknown = response.headers
    .get("content-type")
    ?.includes("application/problem+json")
    ? await response.json().catch(() => undefined)
    : undefined;
  if (
    response.status === 401 &&
    !path.startsWith("/auth/") &&
    typeof window !== "undefined"
  ) {
    window.dispatchEvent(new Event("leetkob:session-expired"));
  }
  throw new ApiError(
    problemMessage(problem) ?? "Máy chủ từ chối yêu cầu. Hãy thử lại.",
    response.status,
  );
}

const id = encodeURIComponent;

export function errorMessage(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : "Có lỗi xảy ra. Hãy thử lại.";
}

export function readSession(signal?: AbortSignal, token = "") {
  return request<SessionProfile>("/auth/session", token, { signal });
}

export function startSession(username: string, password: string) {
  return request<SessionProfile>("/auth/sessions", "", {
    method: "POST",
    body: { username, password },
  });
}

export function endSession(token = "") {
  return request<void>("/auth/session", token, { method: "DELETE" });
}

export function activateAccount(code: string, password: string) {
  return request<void>("/auth/activate", "", {
    method: "POST",
    body: { code, password },
  });
}

export function listAccounts(
  token: string,
  cursor: string | null,
  signal?: AbortSignal,
) {
  return request<Page<Account>>(
    `/admin/accounts${cursor ? `?cursor=${id(cursor)}` : ""}`,
    token,
    { signal },
  );
}

export function addAccount(
  token: string,
  body: Pick<Account, "username" | "displayName" | "role">,
) {
  return request<{
    account: Account;
    activationCode: string;
    expiresAt: string;
  }>("/admin/accounts", token, { method: "POST", body });
}

export function changeAccount(
  token: string,
  accountId: string,
  body: Partial<Pick<Account, "active" | "role">>,
) {
  return request<Account>(`/admin/accounts/${id(accountId)}`, token, {
    method: "PATCH",
    body,
  });
}

export function revokeAccountSessions(token: string, accountId: string) {
  return request<void>(
    `/admin/accounts/${id(accountId)}/revoke-sessions`,
    token,
    { method: "POST" },
  );
}

export function createLab(classId: string, token: string, lab: NewLab) {
  return request<{ id: string }>(`/classes/${id(classId)}/labs`, token, {
    method: "POST",
    body: lab,
    timeoutMs: 30_000,
  });
}

export function readLab(lab: string, token: string, signal?: AbortSignal) {
  return request<Lab>(`/labs/${id(lab)}`, token, { signal });
}

export function submitCode(
  lab: string,
  token: string,
  source: string,
  key: string,
) {
  return request<Submission>(`/labs/${id(lab)}/submissions`, token, {
    method: "POST",
    body: { source },
    key,
  });
}

export function readSubmission(
  submission: string,
  token: string,
  signal: AbortSignal,
) {
  return request<Submission>(`/submissions/${id(submission)}`, token, {
    signal,
    timeoutMs: 5_000,
  });
}

export function readGrade(
  submission: string,
  token: string,
  signal: AbortSignal,
) {
  return request<Grade>(`/submissions/${id(submission)}/grade`, token, {
    signal,
  });
}

export function listReviews(lab: string, token: string, signal: AbortSignal) {
  return request<{ items: ReviewItem[] }>(`/labs/${id(lab)}/reviews`, token, {
    signal,
  });
}

export function readReview(
  lab: string,
  submission: string,
  token: string,
  signal: AbortSignal,
) {
  return request<{ source: string; items: ReviewItem[] }>(
    `/labs/${id(lab)}/reviews/${id(submission)}`,
    token,
    { signal },
  );
}

export function decideReview(
  lab: string,
  item: ReviewItem,
  token: string,
  decision: ReviewDecision,
) {
  return request<ReviewItem>(
    `/labs/${id(lab)}/reviews/${id(item.submissionId)}/${id(item.constraint.id)}`,
    token,
    { method: "PUT", body: decision },
  );
}

export function publishLab(lab: string, token: string) {
  return request<{ publishedAt: string; publishedBy: string }>(
    `/labs/${id(lab)}/publish`,
    token,
    { method: "POST" },
  );
}

export interface Term {
  id: string;
  name: string;
  status: "active" | "archived";
}

export interface ClassSummary extends Term {
  termId: string;
}

export interface ClassMember {
  id: string;
  username: string | null;
  displayName: string;
  role: "ta" | "student";
}

export interface RosterPreview {
  previewId: string;
  rows: {
    line: number;
    username: string;
    status: "ready" | "duplicate" | "unknown-account" | "invalid";
    blocking: boolean;
  }[];
}

export function listTerms(token: string, signal?: AbortSignal) {
  return request<Page<Term>>("/admin/terms", token, { signal });
}

export function createTerm(token: string, name: string) {
  return request<Term>("/admin/terms", token, {
    method: "POST",
    body: { name },
  });
}

export function editTerm(
  token: string,
  termId: string,
  status: Term["status"],
) {
  return request<Term>(`/admin/terms/${id(termId)}`, token, {
    method: "PATCH",
    body: { status },
  });
}

export function listClasses(
  token: string,
  termId?: string,
  signal?: AbortSignal,
  cursor?: string | null,
) {
  const query = new URLSearchParams();
  if (termId) query.set("termId", termId);
  if (cursor) query.set("cursor", cursor);
  return request<Page<ClassSummary>>(
    `/classes${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function readClass(
  token: string,
  classId: string,
  signal?: AbortSignal,
) {
  return request<ClassSummary>(`/classes/${id(classId)}`, token, { signal });
}

export function createClass(token: string, termId: string, name: string) {
  return request<ClassSummary>("/admin/classes", token, {
    method: "POST",
    body: { termId, name },
  });
}

export function editClass(
  token: string,
  classId: string,
  body: Partial<Pick<ClassSummary, "name" | "status">>,
) {
  return request<ClassSummary>(`/admin/classes/${id(classId)}`, token, {
    method: "PATCH",
    body,
  });
}

export function classMembers(
  token: string,
  classId: string,
  signal?: AbortSignal,
  cursor?: string | null,
) {
  return request<Page<ClassMember>>(
    `/classes/${id(classId)}/members${cursor ? "?cursor=" + id(cursor) : ""}`,
    token,
    {
      signal,
    },
  );
}

export function editClassMember(
  token: string,
  classId: string,
  accountId: string,
  role: ClassMember["role"],
  present: boolean,
) {
  const prefix = role === "ta" ? "/admin" : "";
  const segment = role === "ta" ? "ta" : "students";
  return request<void>(
    `${prefix}/classes/${id(classId)}/${segment}/${id(accountId)}`,
    token,
    { method: present ? "PUT" : "DELETE" },
  );
}

export function previewRoster(token: string, classId: string, csv: string) {
  return request<RosterPreview>(
    `/classes/${id(classId)}/roster-imports/preview`,
    token,
    { method: "POST", body: { csv } },
  );
}

export function commitRoster(
  token: string,
  classId: string,
  previewId: string,
) {
  return request<{ inserted: number; skipped: number }>(
    `/classes/${id(classId)}/roster-imports/${id(previewId)}/commit`,
    token,
    { method: "POST" },
  );
}

export interface LabDraft {
  id: string;
  classId: string;
  version: number;
  definition: NewLab;
  openedLabId: string | null;
}

export interface LabSummary extends LabMetadata {
  id: string;
  classId: string;
  title: string;
  deadline: string;
  status: "draft" | "open" | "closed" | "published";
}

export interface LabTemplate {
  id: string;
  title: string;
  classId: string;
  definition: NewLab;
}

export interface LabPage extends Page<LabSummary> {
  availableTopics?: string[];
  progress?: Record<DifficultyGroup, { ac: number; total: number }>;
}

type LabQuery = Partial<{
  difficulty: DifficultyGroup;
  topic: string;
  q: string;
  status: LabSummary["status"];
  dueBefore: string;
  cursor: string;
}>;

export function listLabs(
  token: string,
  classId: string | null,
  filters: LabQuery,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams(filters);
  const base = classId ? `/classes/${id(classId)}/labs` : "/me/labs";
  return request<LabPage>(
    `${base}${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function readDraft(
  token: string,
  draftId: string,
  signal?: AbortSignal,
) {
  return request<LabDraft>(`/lab-drafts/${id(draftId)}`, token, { signal });
}

export function createDraft(
  token: string,
  classId: string,
  body: { definition: NewLab } | { templateId: string },
) {
  return request<LabDraft>(`/classes/${id(classId)}/lab-drafts`, token, {
    method: "POST",
    body,
    timeoutMs: 30_000,
  });
}

export function saveDraft(
  token: string,
  draftId: string,
  expectedVersion: number,
  definition: NewLab,
) {
  return request<LabDraft>(`/lab-drafts/${id(draftId)}`, token, {
    method: "PATCH",
    body: { expectedVersion, definition },
    timeoutMs: 30_000,
  });
}

export function openDraft(
  token: string,
  draftId: string,
  expectedVersion: number,
) {
  return request<{ id: string }>(`/lab-drafts/${id(draftId)}/open`, token, {
    method: "POST",
    body: { expectedVersion },
  });
}

export function previewDraft(token: string, draftId: string) {
  return request<Lab>(`/lab-drafts/${id(draftId)}/student-preview`, token);
}

export function listLabTemplates(
  token: string,
  q: string,
  signal?: AbortSignal,
) {
  return request<Page<LabTemplate>>(`/lab-templates?q=${id(q)}`, token, {
    signal,
  });
}

export function addLabTemplate(
  token: string,
  origin: { labId: string } | { draftId: string },
) {
  return request<LabTemplate>("/lab-templates", token, {
    method: "POST",
    body: origin,
  });
}

export interface PreflightResult {
  status: "queued" | "running" | "retrying" | "completed";
  draftVersion: number;
  stale: boolean;
  referenceVerdicts: {
    verdict: Verdict | "CE";
    tests: { test: number; verdict: Verdict }[];
  } | null;
  samples: {
    label: string;
    verdict: Verdict | "CE";
    tests: { test: number; verdict: Verdict }[];
  }[];
  warnings: { code: "incorrect-sample-passed"; label: string }[];
}

export interface PreflightInput {
  draftVersion: number;
  referenceSource: string;
  incorrectSamples: { label: string; source: string }[];
}

export function startPreflight(
  token: string,
  draftId: string,
  key: string,
  body: PreflightInput,
) {
  return request<{ id: string; status: "queued" }>(
    `/lab-drafts/${id(draftId)}/preflight-runs`,
    token,
    { method: "POST", key, body },
  );
}

export function readPreflight(
  token: string,
  draftId: string,
  runId: string,
  signal?: AbortSignal,
) {
  return request<PreflightResult>(
    `/lab-drafts/${id(draftId)}/preflight-runs/${id(runId)}`,
    token,
    { signal },
  );
}

export interface MySubmissionSummary {
  id: string;
  labId: string;
  title: string;
  submittedAt: string | null;
  status: Submission["status"];
  verdict?: Verdict | "CE";
  isCounted: boolean;
}

type HistoryFilters = Partial<{
  classId: string;
  labId: string;
  cursor: string;
}>;

export function listMySubmissions(
  token: string,
  filters: HistoryFilters = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams(filters);
  return request<Page<MySubmissionSummary>>(
    `/me/submissions${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function listLabSubmissions(
  token: string,
  labId: string,
  cursor?: string | null,
  signal?: AbortSignal,
) {
  return request<Page<MySubmissionSummary>>(
    `/labs/${id(labId)}/my-submissions${cursor ? `?cursor=${id(cursor)}` : ""}`,
    token,
    { signal },
  );
}

export interface PublicationReadiness {
  classId: string;
  deadline: string;
  countedPendingJudge: number;
  pendingReviews: number;
  pendingRechecks: number;
  canPublish: boolean;
  publishedAt: string | null;
}

export interface GradeRevision {
  revision: number;
  previousScore: number | null;
  score: number;
  reason: string;
  decidedAt: string;
}

export interface GradeRow {
  submissionId: string;
  labId: string;
  studentId: string;
  title: string;
  score: number;
  revision: number;
  publishedAt: string;
}

export interface StudentGrade extends GradeRow {
  classId: string;
  deductions: Grade["deductions"];
  history: GradeRevision[];
  appeals?: Record<string, string>;
}

export interface Appeal {
  id: string;
  submissionId: string;
  constraintId: string;
  classId: string;
  labId: string;
  studentId: string;
  deduction: Grade["deductions"][number];
  reason: string;
  state: "pending" | "accepted" | "rejected";
  version: number;
  filedAt: string;
  appealDeadline: string;
  decision: {
    decidedBy?: string;
    decidedAt?: string;
    reason: string;
    previousScore: number;
    score: number;
    gradeRevision: number;
  } | null;
}

export function readPublicationReadiness(
  labId: string,
  token: string,
  signal?: AbortSignal,
) {
  return request<PublicationReadiness>(
    `/labs/${id(labId)}/publication-readiness`,
    token,
    { signal },
  );
}

export function listMyGrades(
  token: string,
  classId?: string,
  cursor?: string | null,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (classId) query.set("classId", classId);
  if (cursor) query.set("cursor", cursor);
  return request<Page<StudentGrade>>(
    `/me/grades${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function listGradebook(
  token: string,
  classId: string,
  labId?: string,
  cursor?: string | null,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (labId) query.set("labId", labId);
  if (cursor) query.set("cursor", cursor);
  return request<Page<GradeRow & { studentName: string }>>(
    `/classes/${id(classId)}/gradebook${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function downloadGradebook(
  token: string,
  classId: string,
  labId?: string,
) {
  return request<Blob>(
    `/classes/${id(classId)}/gradebook.csv${labId ? "?labId=" + id(labId) : ""}`,
    token,
    { responseMode: "blob" },
  );
}

export function listAppeals(
  token: string,
  classId?: string,
  cursor?: string | null,
  signal?: AbortSignal,
) {
  const path = classId ? `/classes/${id(classId)}/appeals` : "/me/appeals";
  return request<Page<Appeal>>(
    `${path}${cursor ? "?cursor=" + id(cursor) : ""}`,
    token,
    { signal },
  );
}

export function readAppeal(
  token: string,
  appealId: string,
  signal?: AbortSignal,
) {
  return request<Appeal>(`/appeals/${id(appealId)}`, token, { signal });
}

export function fileAppeal(
  token: string,
  submissionId: string,
  constraintId: string,
  reason: string,
) {
  return request<Appeal>(
    `/submissions/${id(submissionId)}/deductions/${id(constraintId)}/appeals`,
    token,
    { method: "POST", body: { reason } },
  );
}

export function resolveAppeal(
  token: string,
  appealId: string,
  expectedVersion: number,
  decision: "accepted" | "rejected",
  reason: string,
) {
  return request<Appeal>(`/appeals/${id(appealId)}/decision`, token, {
    method: "PUT",
    body: { expectedVersion, decision, reason },
  });
}

export interface Notification {
  id: string;
  kind:
    | "lab.published"
    | "appeal.resolved"
    | "lab-deadline-reminder"
    | "appeal-deadline-reminder";
  createdAt: string;
  readAt: string | null;
  target: {
    kind: "lab" | "grade" | "appeal";
    classId: string;
    labId: string;
    submissionId?: string;
    appealId?: string;
  } | null;
}

export interface CalendarMilestone {
  id: string;
  kind: "lab-deadline" | "appeal-deadline";
  dueAt: string;
  classId: string;
  labId: string;
  title: string;
  submissionId?: string;
}

export function listNotifications(
  token: string,
  unread: boolean,
  cursor?: string | null,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ unread: String(unread) });
  if (cursor) query.set("cursor", cursor);
  return request<Page<Notification> & { unreadCount: number }>(
    `/me/notifications?${query}`,
    token,
    { signal },
  );
}

export function markNotificationRead(
  token: string,
  notificationId: string,
  signal?: AbortSignal,
) {
  return request<Notification>(
    `/me/notifications/${id(notificationId)}/read`,
    token,
    { method: "PUT", signal },
  );
}

export function readCalendar(
  token: string,
  filter: { from: string; to: string; classId?: string | undefined },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ from: filter.from, to: filter.to });
  if (filter.classId) query.set("classId", filter.classId);
  return request<{ items: CalendarMilestone[] }>(
    `/me/calendar?${query}`,
    token,
    { signal },
  );
}

export interface RubricRevision {
  labId: string;
  version: number;
  changedAt: string | null;
  reason: string | null;
  constraints: (Constraint & { clarification?: string })[];
}

export function listRubricRevisions(
  token: string,
  labId: string,
  signal?: AbortSignal,
) {
  return request<{ items: RubricRevision[] }>(
    `/labs/${id(labId)}/rubric-revisions`,
    token,
    { signal },
  );
}

export function reviseRubric(
  token: string,
  labId: string,
  body: {
    expectedVersion: number;
    reason: string;
    changes: {
      constraintId: string;
      deduction?: number;
      clarification?: string;
      remove?: true;
    }[];
  },
) {
  return request<RubricRevision>(`/labs/${id(labId)}/rubric`, token, {
    method: "PATCH",
    body,
  });
}

export interface ReviewTask {
  classId: string;
  labId: string;
  submissionId: string;
  constraintId: string;
  required: boolean;
  proposedVerdict: ReviewItem["verdict"];
  state: "pending" | "unsure" | "reviewed";
  assigneeId: string | null;
  version: number;
}

export interface LabSubmissionOverview {
  submissionId: string;
  studentId: string;
  status: Submission["status"];
  verdict: Verdict | "CE" | null;
  counted: boolean;
}

export interface TaDashboardData {
  classes: { id: string; name: string }[];
  upcomingLabs: {
    id: string;
    classId: string;
    title: string;
    deadline: string;
    publishedAt: string | null;
  }[];
  countsByLab: {
    labId: string;
    classId: string;
    title: string;
    deadline: string;
    submitted: number;
    missing: number;
    attempts: number;
    requiredPending: number;
    unsure: number;
    judgingPending: number;
  }[];
}

interface ProgressLab {
  labId: string;
  title: string;
  deadline: string;
  status: Exclude<LabSummary["status"], "draft">;
}

export interface StudentLabProgress extends ProgressLab {
  classId: string;
  attempt: "missing" | "pending" | "not-accepted" | "accepted";
}

export interface ClassProgressData {
  students: {
    id: string;
    displayName: string;
    submitted: number;
    accepted: number;
  }[];
  labs: (ProgressLab & { missing: string[] })[];
}

export function readMyProgress(token: string, signal?: AbortSignal) {
  return request<{ items: StudentLabProgress[] }>("/me/progress", token, {
    signal,
  });
}

export function readClassProgress(
  token: string,
  classId: string,
  signal?: AbortSignal,
) {
  return request<ClassProgressData>(`/classes/${id(classId)}/progress`, token, {
    signal,
  });
}

export function readTaDashboard(token: string, signal?: AbortSignal) {
  return request<TaDashboardData>("/me/ta-dashboard", token, { signal });
}

export function listReviewTasks(
  token: string,
  filters: Partial<{
    classId: string;
    state: ReviewTask["state"];
    cursor: string;
  }> = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams(filters);
  return request<Page<ReviewTask>>(
    `/me/review-tasks${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function readLabSubmissionOverview(
  token: string,
  labId: string,
  filters: Partial<{ verdict: string; cursor: string }> = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams(filters);
  return request<
    Page<LabSubmissionOverview> & {
      roster: { total: number; submitted: number; missing: number };
    }
  >(
    `/labs/${id(labId)}/submission-overview${query.size ? "?" + query.toString() : ""}`,
    token,
    { signal },
  );
}

export function assignReview(
  token: string,
  labId: string,
  submissionId: string,
  constraintId: string,
  assigneeId: string | null,
  expectedVersion: number,
) {
  return request<{
    submissionId: string;
    constraintId: string;
    assigneeId: string | null;
    version: number;
  }>(
    `/labs/${id(labId)}/review-assignments/${id(submissionId)}/${id(constraintId)}`,
    token,
    { method: "PUT", body: { assigneeId, expectedVersion } },
  );
}

export function decideVersionedReview(
  token: string,
  labId: string,
  item: Pick<ReviewItem, "submissionId" | "constraint">,
  decision: ReviewDecision,
  expectedVersion: number,
) {
  return request<ReviewItem>(
    `/labs/${id(labId)}/reviews/${id(item.submissionId)}/${id(item.constraint.id)}/decision`,
    token,
    { method: "PUT", body: { ...decision, expectedVersion } },
  );
}

export function readOperations(token: string, signal?: AbortSignal) {
  return request<OperationsOverview>("/ops/overview", token, { signal });
}

export function readOperationMetrics(
  token: string,
  from: Date,
  signal?: AbortSignal,
) {
  return request<OperationsMetrics>(
    `/ops/metrics?from=${from.toISOString()}`,
    token,
    { signal },
  );
}

export function readOperationAlerts(token: string, signal?: AbortSignal) {
  return request<OperationAlerts>("/ops/alerts", token, { signal });
}

export function readOperationsBudget(
  token: string,
  labId: string,
  signal?: AbortSignal,
) {
  return request<OperationsBudget>(`/ops/labs/${id(labId)}/budget`, token, {
    signal,
  });
}

export function readOperationReports<K extends keyof OperationReportMap>(
  token: string,
  kind: K,
  signal?: AbortSignal,
) {
  return request<{ items: OperationReportMap[K][] }>(
    `/ops/reports/${kind}`,
    token,
    { signal },
  );
}

export function readOperationEvents(
  token: string,
  traceId?: string,
  signal?: AbortSignal,
) {
  return request<{ items: OperationEvent[] }>(
    `/ops/events${traceId ? "?traceId=" + id(traceId) : ""}`,
    token,
    { signal },
  );
}

export function linkLegacyAccount(
  token: string,
  accountId: string,
  legacyId: string,
) {
  return request<void>(
    `/admin/accounts/${id(accountId)}/legacy-identity`,
    token,
    { method: "PUT", body: { legacyId } },
  );
}
