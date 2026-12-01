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

export interface Lab {
  id: string;
  title: string;
  statement: string;
  deadline: string;
  constraints: Constraint[];
  publishedAt: string | null;
}

export interface NewLab {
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
  }: RequestOptions = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(key === undefined ? {} : { "Idempotency-Key": key }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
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

export function readSession(signal?: AbortSignal) {
  return request<SessionProfile>("/auth/session", "", { signal });
}

export function startSession(username: string, password: string) {
  return request<SessionProfile>("/auth/sessions", "", {
    method: "POST",
    body: { username, password },
  });
}

export function endSession() {
  return request<void>("/auth/session", "", { method: "DELETE" });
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
