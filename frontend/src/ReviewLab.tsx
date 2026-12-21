import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  ApiError,
  assignReview,
  classMembers,
  decideReview,
  decideVersionedReview,
  errorMessage,
  listReviews,
  publishLab,
  readLab,
  readPublicationReadiness,
  readReview,
  type Lab,
  type ClassMember,
  type ReviewDecision,
  type ReviewItem,
  type PublicationReadiness,
} from "./api.js";
import { LabRubricHistory } from "./LabRubricHistory.js";
import { PublishReadinessPanel } from "./PublishReadinessPanel.js";
import { sourceLines } from "./problem-files.js";
import type { Session } from "./session.js";
import { CodeLine, ErrorText, formatTime, points, Title } from "./ui.js";

const verdictLabels = {
  violation: "Vi phạm",
  unsure: "Không chắc",
  pass: "Đạt",
};
const methodLabels = {
  "hard-rule": "Luật cứng",
  model: "Mô hình",
  "model-off": "Mô hình đang tắt nên kết quả",
  "model-unavailable": "Không gọi được mô hình nên kết quả",
};
const reasonLabels: Record<string, string> = {
  "invalid-model-response": "Mô hình trả lời sai định dạng.",
  "invalid-model-evidence": "Bằng chứng của mô hình không khớp mã nguồn.",
  "model-timeout": "Mô hình trả lời quá thời gian.",
  "model-budget-exhausted": "Đã hết ngân sách gọi mô hình.",
  "model-provider-error": "Dịch vụ mô hình gặp lỗi.",
  "model-input-too-large": "Dữ liệu vượt giới hạn gửi tới mô hình.",
  "missing-model-context": "Thiếu dữ liệu để gọi mô hình.",
};

const keyOf = (item: ReviewItem) =>
  `${item.submissionId}/${item.constraint.id}`;

function state(item: ReviewItem) {
  if (item.review)
    return item.review.verdict === "violation" ? "Đã xác nhận" : "Đã bác bỏ";
  return item.required ? "Cần duyệt" : "Không bắt buộc";
}

function proposal(item: ReviewItem) {
  const lines = item.evidence.map(({ line }) => line).join(", ");
  return [
    `${methodLabels[item.method]}: ${verdictLabels[item.verdict].toLowerCase()}.`,
    lines ? `Bằng chứng ở dòng ${lines}.` : "",
    item.reason ? (reasonLabels[item.reason] ?? "") : "",
  ]
    .filter(Boolean)
    .join(" ");
}

// Mount one per item so a draft never carries over to another decision.
function ReviewSheet({
  source,
  item,
  locked,
  saving,
  onDecide,
}: {
  source: string;
  item: ReviewItem;
  locked: boolean;
  saving: boolean;
  onDecide: (decision: ReviewDecision, advance: boolean) => Promise<void>;
}) {
  const initial = (item.review ?? item).evidence.map(({ line }) => line);
  const [anchor] = useState(Math.max(0, ...initial));
  const [selected, setSelected] = useState(initial);
  const [reason, setReason] = useState(item.review?.reason ?? "");
  const [advance, setAdvance] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (anchor > 0) form.current?.scrollIntoView({ block: "center" });
  }, [anchor]);

  async function decide(decision: ReviewDecision["decision"]) {
    if (saving) return;
    setError("");
    if (!reason.trim()) {
      setError("Nhập lý do trước khi quyết định.");
      return;
    }
    if (decision === "confirm" && selected.length === 0) {
      setError("Bấm số dòng để chọn ít nhất một dòng bằng chứng.");
      return;
    }
    try {
      await onDecide(
        {
          decision,
          reason: reason.trim(),
          ...(decision === "confirm" ? { lines: selected } : {}),
        },
        advance,
      );
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  const note = (
    <form
      ref={form}
      className={`note ${item.verdict}`}
      onSubmit={(event: FormEvent) => event.preventDefault()}
    >
      <span className="mark">−{points(item.constraint.deduction)}</span>
      <div className="stack">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {item.constraint.text}
          </h2>
          <p className="soft">{proposal(item)}</p>
          {item.review && (
            <p>
              <strong>{state(item)}</strong> bởi {item.review.reviewedBy}
            </p>
          )}
        </div>
        <label>
          Lý do
          <textarea
            rows={2}
            maxLength={1000}
            disabled={locked}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        {!locked && (
          <>
            <p className="soft">
              {selected.length > 0
                ? `Dòng bằng chứng đã chọn: ${[...selected].sort((a, b) => a - b).join(", ")}`
                : "Chưa chọn dòng bằng chứng nào."}
            </p>
            {error && <ErrorText>{error}</ErrorText>}
            <label>
              <input
                type="checkbox"
                checked={advance}
                onChange={(event) => setAdvance(event.target.checked)}
              />{" "}
              Lưu rồi chuyển mục tiếp theo
            </label>
            <div className="actions">
              <button
                type="button"
                className="danger"
                disabled={saving}
                onClick={() => {
                  void decide("confirm");
                }}
              >
                Xác nhận vi phạm
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  void decide("dismiss");
                }}
              >
                Bác bỏ
              </button>
            </div>
          </>
        )}
      </div>
    </form>
  );

  return (
    <>
      {anchor === 0 && note}
      <div className="code">
        {sourceLines(source).map((line, index) => {
          const number = index + 1;
          const marked = selected.includes(number);
          return (
            <Fragment key={number}>
              <CodeLine
                marked={marked}
                number={
                  <button
                    type="button"
                    className="line-number"
                    disabled={locked || line.trim() === ""}
                    aria-pressed={marked}
                    aria-label={`Dòng bằng chứng ${number}`}
                    onClick={() =>
                      setSelected(
                        marked
                          ? selected.filter((entry) => entry !== number)
                          : [...selected, number],
                      )
                    }
                  >
                    {number}
                  </button>
                }
              >
                {line}
              </CodeLine>
              {number === anchor && note}
            </Fragment>
          );
        })}
      </div>
    </>
  );
}

export function ReviewLab({
  lab,
  session,
  initialSelection,
}: {
  lab: Lab;
  session: Session;
  initialSelection?:
    | { submissionId: string; constraintId?: string }
    | undefined;
}) {
  const { token } = session;
  const [queue, setQueue] = useState<ReviewItem[]>();
  const [queueError, setQueueError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<
    | {
        submissionId: string;
        constraintId?: string;
      }
    | undefined
  >(initialSelection);
  const [detail, setDetail] = useState<{
    id: string;
    source: string;
    items: ReviewItem[];
  }>();
  const [detailError, setDetailError] = useState("");
  const [older, setOlder] = useState("");
  const [publishedAt, setPublishedAt] = useState(lab.publishedAt);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [readiness, setReadiness] = useState<PublicationReadiness>();
  const [staff, setStaff] = useState<ClassMember[]>([]);
  const [assignedError, setAssignedError] = useState("");
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const currentClassId = readiness?.classId;

  useEffect(() => {
    if (!currentClassId) return;
    const controller = new AbortController();
    const classId = currentClassId;
    async function load() {
      const entries: ClassMember[] = [];
      let cursor: string | null = null;
      do {
        const result = await classMembers(
          token,
          classId,
          controller.signal,
          cursor,
        );
        entries.push(...result.items.filter((entry) => entry.role === "ta"));
        cursor = result.nextCursor;
      } while (cursor && !controller.signal.aborted);
      if (!controller.signal.aborted) setStaff(entries);
    }
    void load().catch(() => undefined);
    return () => controller.abort();
  }, [token, currentClassId]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const [{ items }, current, checks] = await Promise.all([
          listReviews(lab.id, token, controller.signal),
          readLab(lab.id, token, controller.signal),
          readPublicationReadiness(lab.id, token, controller.signal).catch(
            () => undefined,
          ),
        ]);
        if (controller.signal.aborted) return;
        setQueue(items);
        setReadiness(checks);
        if (current.publishedAt) setPublishedAt(current.publishedAt);
        setQueueError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        setQueueError(errorMessage(error));
      }
      timer = setTimeout(() => {
        void poll();
      }, 5000);
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [lab.id, token, refresh]);

  const submissionId = selected?.submissionId;
  useEffect(() => {
    if (!submissionId) return;
    const controller = new AbortController();
    readReview(lab.id, submissionId, token, controller.signal)
      .then((next) => {
        setDetail({ id: submissionId, ...next });
        setDetailError("");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setDetailError(errorMessage(error));
      });
    return () => controller.abort();
  }, [lab.id, selected, submissionId, token]);

  function select(next: typeof selected) {
    setDetailError("");
    setSelected(next);
  }

  const groups = new Map<string, ReviewItem[]>();
  for (const item of queue ?? [])
    groups.set(item.submissionId, [
      ...(groups.get(item.submissionId) ?? []),
      item,
    ]);
  const pending = (queue ?? []).filter((item) => item.required && !item.review);
  const opened = detail?.id === submissionId ? detail : undefined;
  const item =
    opened?.items.find(
      ({ constraint }) => constraint.id === selected?.constraintId,
    ) ?? opened?.items[0];
  const olderOpened =
    opened && !groups.has(opened.id) && opened.items.length > 0;

  async function decide(decision: ReviewDecision, advance: boolean) {
    if (!item || saving) return;
    setSaving(true);
    let updated: ReviewItem;
    try {
      updated =
        item.version === undefined
          ? await decideReview(lab.id, item, token, decision)
          : await decideVersionedReview(
              token,
              lab.id,
              item,
              decision,
              item.version,
            );
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setSelected((current) => current && { ...current });
        setRefresh((count) => count + 1);
      }
      throw failure;
    } finally {
      setSaving(false);
    }
    const same = (entry: ReviewItem) => keyOf(entry) === keyOf(updated);
    setDetail(
      (current) =>
        current && {
          ...current,
          items: current.items.map((entry) => (same(entry) ? updated : entry)),
        },
    );
    // Restart the detail read, which may have started before this save.
    const next = advance ? pending.find((entry) => !same(entry)) : undefined;
    if (next)
      select({
        submissionId: next.submissionId,
        constraintId: next.constraint.id,
      });
    else setSelected((current) => current && { ...current });
    setRefresh((count) => count + 1);
  }

  async function assign(assigneeId: string | null) {
    if (!item || item.version === undefined || saving) return;
    setSaving(true);
    setAssignedError("");
    try {
      const result = await assignReview(
        token,
        lab.id,
        item.submissionId,
        item.constraint.id,
        assigneeId,
        item.version,
      );
      setDetail(
        (current) =>
          current && {
            ...current,
            items: current.items.map((entry) =>
              keyOf(entry) === keyOf(item)
                ? {
                    ...entry,
                    assigneeId: result.assigneeId,
                    version: result.version,
                  }
                : entry,
            ),
          },
      );
      setRefresh((count) => count + 1);
    } catch (failure) {
      setAssignedError(errorMessage(failure));
      setSelected((current) => current && { ...current });
      setRefresh((count) => count + 1);
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (publishing || !readiness?.canPublish) return;
    setPublishing(true);
    setPublishError("");
    try {
      setPublishedAt((await publishLab(lab.id, token)).publishedAt);
    } catch (error) {
      setPublishError(errorMessage(error));
      setRefresh((count) => count + 1);
    } finally {
      setPublishing(false);
      dialog.current?.close();
    }
  }

  function row(entry: ReviewItem) {
    const active = item && keyOf(item) === keyOf(entry);
    return (
      <li key={keyOf(entry)}>
        <button
          type="button"
          className="queue-item"
          aria-pressed={active ?? false}
          onClick={() =>
            select({
              submissionId: entry.submissionId,
              constraintId: entry.constraint.id,
            })
          }
        >
          <span className="mono">{entry.constraint.id}</span>
          <span className={`tag ${entry.verdict}`}>
            {verdictLabels[entry.verdict]}
          </span>
          <span className={entry.verdict === "pass" ? "soft" : "minus"}>
            −{points(entry.constraint.deduction)}
          </span>
          <span className="soft">{state(entry)}</span>
        </button>
      </li>
    );
  }

  return (
    <main>
      <div className="head">
        <div>
          <Title>{lab.title}</Title>
          <p className="soft">
            Mã lab <code>{lab.id}</code>
          </p>
          <p className="soft">Hạn nộp {formatTime(lab.deadline)}</p>
          <div className="actions">
            <a href={`#/labs/${encodeURIComponent(lab.id)}/submissions`}>
              Bài nộp của lớp
            </a>
            {publishedAt && currentClassId && (
              <a
                href={`#/classes/${encodeURIComponent(currentClassId)}/gradebook`}
              >
                Mở sổ điểm
              </a>
            )}
            <a href={`#/labs/${encodeURIComponent(lab.id)}/budget`}>
              Ngân sách soát
            </a>
          </div>
        </div>
        {publishedAt ? (
          <p className="tag pass" role="status">
            Đã công bố lúc {formatTime(publishedAt)}
          </p>
        ) : (
          <>
            {queue && pending.length > 0 && (
              <span className="tag unsure">
                Còn {pending.length} mục cần duyệt
              </span>
            )}
            <button
              className="primary"
              disabled={!readiness?.canPublish}
              onClick={() => dialog.current?.showModal()}
            >
              Công bố điểm
            </button>
          </>
        )}
      </div>
      {readiness && (
        <div className="narrow">
          <PublishReadinessPanel readiness={readiness} />
        </div>
      )}
      <div className="narrow">
        <LabRubricHistory
          labId={lab.id}
          session={session}
          published={publishedAt !== null}
          onChange={() => setRefresh((count) => count + 1)}
        />
      </div>
      {publishError && (
        <div className="banner">
          <ErrorText>{publishError}</ErrorText>
        </div>
      )}
      <dialog ref={dialog} aria-labelledby="publish-title">
        <h2 id="publish-title">Công bố điểm của lab này?</h2>
        <p>
          Sinh viên sẽ thấy điểm và các khoản trừ đã xác nhận. Không thể hoàn
          tác.
        </p>
        <div className="actions">
          <button
            className="primary"
            disabled={publishing}
            onClick={() => {
              void publish();
            }}
          >
            {publishing ? "Đang công bố…" : "Công bố điểm"}
          </button>
          <button
            type="button"
            disabled={publishing}
            onClick={() => dialog.current?.close()}
          >
            Để sau
          </button>
        </div>
      </dialog>
      <div className="review">
        <aside aria-label="Hàng đợi duyệt">
          {queueError && <ErrorText>{queueError}</ErrorText>}
          {!queue && !queueError && <p className="soft">Đang tải hàng đợi…</p>}
          {queue?.length === 0 && (
            <p className="soft">
              Chưa có bài được chấp nhận nào. Hàng đợi tự cập nhật khi chấm
              xong.
            </p>
          )}
          {[...groups].map(([id, entries]) => (
            <section key={id}>
              <h3 className="mono" title={id}>
                {id.slice(0, 8)}
              </h3>
              <ul>{entries.map(row)}</ul>
            </section>
          ))}
          {olderOpened && (
            <section>
              <h3 title={opened.id}>
                <span className="mono">{opened.id.slice(0, 8)}</span> (lần nộp
                cũ)
              </h3>
              <ul>{opened.items.map(row)}</ul>
            </section>
          )}
          <form
            className="stack older"
            onSubmit={(event) => {
              event.preventDefault();
              if (older.trim()) select({ submissionId: older.trim() });
            }}
          >
            <label>
              Mở lần nộp cũ theo mã
              <input
                required
                className="mono"
                autoComplete="off"
                value={older}
                onChange={(event) => setOlder(event.target.value)}
              />
            </label>
            <p className="soft">
              Hàng đợi chỉ gồm lần nộp cuối của mỗi sinh viên.
            </p>
            <div>
              <button>Mở bài nộp</button>
            </div>
          </form>
        </aside>
        <section className="sheet" aria-label="Bài nộp">
          <div className="sheet-head">
            <span className="mono">
              {submissionId ?? "Chọn một mục để xem mã nguồn"}
            </span>
            {item && !publishedAt && (
              <span className="soft">
                Bấm số dòng để thêm hoặc bỏ bằng chứng
              </span>
            )}
          </div>
          {detailError && (
            <div className="inset">
              <ErrorText>{detailError}</ErrorText>
            </div>
          )}
          {submissionId && !opened && !detailError && (
            <p className="soft inset">Đang tải mã nguồn…</p>
          )}
          {opened && !item && (
            <>
              <p className="soft inset">
                Bài này không có ràng buộc nào cần xét.
              </p>
              <div className="code">
                {sourceLines(opened.source).map((line, index) => (
                  <CodeLine key={index} number={index + 1}>
                    {line}
                  </CodeLine>
                ))}
              </div>
            </>
          )}
          {opened && item && (
            <>
              {!publishedAt &&
                item.version !== undefined &&
                staff.length > 0 && (
                  <div className="inset">
                    <label>
                      Trợ giảng phụ trách{" "}
                      <select
                        value={item.assigneeId ?? ""}
                        disabled={saving}
                        onChange={(event) => {
                          void assign(event.target.value || null);
                        }}
                      >
                        <option value="">Chưa phân công</option>
                        {staff.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    {assignedError && <ErrorText>{assignedError}</ErrorText>}
                  </div>
                )}
              <ReviewSheet
                key={keyOf(item)}
                source={opened.source}
                item={item}
                locked={publishedAt !== null}
                saving={saving}
                onDecide={decide}
              />
            </>
          )}
        </section>
      </div>
    </main>
  );
}
