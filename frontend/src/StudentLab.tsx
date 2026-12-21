import { useEffect, useState, type FormEvent } from "react";

import {
  ApiError,
  errorMessage,
  listLabSubmissions,
  readGrade,
  readLab,
  readSubmission,
  submitCode,
  type Grade,
  type Lab,
  type MySubmissionSummary,
  type Submission,
  type Verdict,
} from "./api.js";
import { LabMetadata } from "./LabMetadata.js";
import { ProblemStatement } from "./ProblemStatement.js";
import { useSourceDraft } from "./use-source-draft.js";
import { sourceLines } from "./problem-files.js";
import { LabRubricHistory } from "./LabRubricHistory.js";
import { SubmissionHistory } from "./SubmissionHistory.js";
import {
  attempts,
  rememberAttempt,
  sessionScope,
  resolveSubmission,
  submissionKey,
  type Session,
} from "./session.js";
import { ErrorText, formatTime, points, Title } from "./ui.js";

const LIMIT = 64 * 1024;
const verdictLabels: Record<Verdict | "CE", string> = {
  AC: "Chấp nhận",
  WA: "Sai kết quả",
  TLE: "Quá thời gian",
  MLE: "Quá bộ nhớ",
  RE: "Lỗi khi chạy",
  CE: "Lỗi biên dịch",
};

function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(Date.now);
  const end = Date.parse(deadline);
  useEffect(() => {
    if (end <= Date.now()) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= end) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [end]);
  const seconds = Math.ceil((end - now) / 1000);
  const days = Math.floor(seconds / 86400);
  const time = [
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
  return (
    <strong role="timer">
      {seconds > 0
        ? "Còn " + (days ? days + " ngày " : "") + time
        : "Đã hết hạn"}
    </strong>
  );
}

function Result({ submission }: { submission: Submission }) {
  if (submission.status !== "judged")
    return (
      <div className="result pending">
        <strong>
          {submission.status === "queued" ? "Đang xếp hàng" : "Đang chấm"}
        </strong>
      </div>
    );
  const { verdict, tests } = submission.result;
  return (
    <div className={verdict === "AC" ? "result passed" : "result failed"}>
      <span className="verdict">{verdict}</span>
      <div>
        <strong>{verdictLabels[verdict]}</strong>
        {verdict === "AC" && (
          <p>
            AC chỉ xác nhận bài đã qua các test. Điểm chính thức có sau khi trợ
            giảng công bố.
          </p>
        )}
        <ol className="tests">
          {tests.map((test, index) => (
            <li key={index} title={verdictLabels[test.verdict]}>
              Test {index + 1}{" "}
              <b className={test.verdict === "AC" ? "success" : "error"}>
                {test.verdict}
              </b>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function GradeView({ grade }: { grade: Grade }) {
  return (
    <>
      <p className="score">{points(grade.score)}/10</p>
      <ul>
        {grade.deductions.map((item) => (
          <li className="deduction" key={item.constraint}>
            <span>
              {item.description}
              <span className="soft block">{item.reason}</span>
              {item.evidence.map(({ line, text }) => (
                <code className="block" key={line}>
                  {line}: {text.trim()}
                </code>
              ))}
            </span>
            <span className="minus">−{points(item.deduction)} điểm</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function StudentLab({
  lab,
  session,
  initialReceipt,
}: {
  lab: Lab;
  session: Session;
  initialReceipt?: string | undefined;
}) {
  const { token } = session;
  const scope = sessionScope(session);
  const [history, setHistory] = useState(() => attempts(scope, lab.id));
  const [tracked, setTracked] = useState(initialReceipt);
  const [serverHistory, setServerHistory] = useState<MySubmissionSummary[]>();
  const [submission, setSubmission] = useState<Submission>();
  const { source, edit, savedAt } = useSourceDraft(session, lab.id);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [pollError, setPollError] = useState("");
  const [grade, setGrade] = useState<Grade>();
  const [gradeNote, setGradeNote] = useState("");
  const [publishedAt, setPublishedAt] = useState(lab.publishedAt);
  const bytes = new TextEncoder().encode(source).length;
  const lineCount = Math.max(16, sourceLines(source).length);
  const judged = submission?.status === "judged" && submission.id === tracked;

  useEffect(() => {
    const controller = new AbortController();
    void listLabSubmissions(token, lab.id, null, controller.signal).then(
      ({ items }) => {
        if (controller.signal.aborted) return;
        setServerHistory(items);
        setTracked((current) => current ?? items[0]?.id);
      },
      () => {
        if (!controller.signal.aborted)
          setTracked((current) => current ?? history[0]);
      },
    );
    return () => controller.abort();
  }, [token, lab.id, history, judged]);

  async function attach(file: File) {
    setSendError("");
    if (file.size > LIMIT || !/\.cpp$/i.test(file.name)) {
      setSendError("Chọn tệp .cpp không quá 64 KiB.");
      return;
    }
    if (
      source &&
      !window.confirm("Ghi đè mã nguồn hiện tại bằng tệp .cpp đã chọn?")
    )
      return;
    setReading(true);
    try {
      edit(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        ),
      );
    } catch {
      setSendError("Không đọc được tệp. Hãy dùng tệp UTF-8.");
    } finally {
      setReading(false);
    }
  }

  useEffect(() => {
    if (!tracked) return;
    const id = tracked;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const next = await readSubmission(id, token, controller.signal);
        if (controller.signal.aborted) return;
        setSubmission(next);
        setPollError("");
        if (next.status === "judged") return;
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setPollError(error.message);
          return;
        }
        setPollError("Mất kết nối. Đang thử lại…");
      }
      timer = setTimeout(() => {
        void poll();
      }, 1000);
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [tracked, token]);

  useEffect(() => {
    if (!tracked || !judged) return;
    const id = tracked;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        setGrade(await readGrade(id, token, controller.signal));
        return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setGradeNote(
          error instanceof ApiError && error.status === 404
            ? publishedAt
              ? "Chỉ lần nộp cuối được tính điểm."
              : ""
            : "Chưa tải được điểm. Đang thử lại…",
        );
        if (error instanceof ApiError && error.status === 404) {
          if (publishedAt) return;
          const next = await readLab(lab.id, token, controller.signal).catch(
            () => undefined,
          );
          if (controller.signal.aborted) return;
          if (next?.publishedAt) {
            setPublishedAt(next.publishedAt);
            return;
          }
        }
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
  }, [tracked, judged, token, lab.id, publishedAt]);

  function track(id: string) {
    setTracked(id);
    setSubmission(undefined);
    setGrade(undefined);
    setGradeNote("");
    setPollError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || reading) return;
    setSending(true);
    setSendError("");
    const key = submissionKey(session, lab.id, source);
    try {
      const receipt = await submitCode(lab.id, token, source, key);
      resolveSubmission(session, lab.id, source);
      setHistory(rememberAttempt(scope, lab.id, receipt.id));
      track(receipt.id);
      setSubmission(receipt);
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500
      )
        resolveSubmission(session, lab.id, source);
      setSendError(errorMessage(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <main>
      <div className="head">
        <div>
          <Title>{lab.title}</Title>
          <LabMetadata lab={lab} />
          <p className="soft">
            Hạn nộp {formatTime(lab.deadline)} ·{" "}
            <Countdown deadline={lab.deadline} />
          </p>
          <a href={`#/labs/${encodeURIComponent(lab.id)}/history`}>
            Xem mọi lần nộp
          </a>
        </div>
      </div>
      <div className="student">
        <section className="brief">
          <h2>Điểm</h2>
          {grade ? (
            <GradeView grade={grade} />
          ) : (
            <p className="soft" role="status">
              {gradeNote || "Điểm hiện ở đây sau khi trợ giảng công bố."}
            </p>
          )}
          <h2>Đề bài</h2>
          <ProblemStatement text={lab.statement} />
          <h2>Ràng buộc</h2>
          <LabRubricHistory
            labId={lab.id}
            session={session}
            published={publishedAt !== null}
          />
          {lab.constraints.length === 0 && (
            <p className="soft">Lab này không có ràng buộc.</p>
          )}
          <ul>
            {lab.constraints.map(({ id, text, deduction }) => (
              <li className="deduction" key={id}>
                <span>{text}</span>
                <span className="minus">−{points(deduction)} điểm</span>
              </li>
            ))}
          </ul>
        </section>
        <div className="sheet">
          <form
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            <div className="sheet-head">
              <label htmlFor="source">Mã nguồn C++17</label>
              <label>
                Tải tệp .cpp{" "}
                <input
                  type="file"
                  accept=".cpp"
                  disabled={sending || reading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void attach(file);
                    event.target.value = "";
                  }}
                />
              </label>
            </div>
            <div
              id="draft"
              role="status"
              className={
                savedAt === undefined ? "sheet-head error" : "sheet-head soft"
              }
            >
              {reading
                ? "Đang đọc tệp…"
                : savedAt === undefined
                  ? "Không thể lưu nháp trong tab này. Hãy sao chép mã nguồn để dự phòng."
                  : savedAt
                    ? "Đã lưu nháp trong tab này lúc " +
                      new Date(savedAt).toLocaleString("vi-VN")
                    : "Bản nháp chỉ được lưu trong tab này."}
            </div>
            <div className="editor">
              <pre aria-hidden="true">
                {Array.from({ length: lineCount }, (_, at) => at + 1).join(
                  "\n",
                )}
              </pre>
              <textarea
                id="source"
                readOnly={reading}
                required
                spellCheck={false}
                wrap="off"
                rows={lineCount}
                value={source}
                placeholder="Dán mã nguồn của bạn vào đây"
                aria-describedby="size notice draft"
                onChange={(event) => edit(event.target.value)}
              />
            </div>
            <div className="submit-bar">
              <p id="notice" className="soft">
                Bài được chấp nhận sẽ được kiểm tra ràng buộc tự động, có thể
                bằng mô hình AI, sau khi bỏ chú thích và danh tính. Trợ giảng
                quyết định mọi khoản trừ.
              </p>
              <p className="soft">
                Lần nộp hợp lệ cuối cùng trước hạn được tính điểm, kể cả khi
                chưa AC.
              </p>
              <span id="size" className={bytes > LIMIT ? "error" : "soft"}>
                {bytes.toLocaleString("vi-VN")} B / 64 KiB
              </span>
              <button
                className="primary"
                disabled={sending || reading || !source.trim() || bytes > LIMIT}
              >
                {sending ? "Đang nộp…" : "Nộp bài"}
              </button>
            </div>
          </form>
          {sendError && <ErrorText>{sendError}</ErrorText>}
          <div aria-live="polite">
            {submission && <Result submission={submission} />}
            {pollError && <p className="error inset">{pollError}</p>}
          </div>
          {serverHistory ? (
            <section className="history" aria-label="Lịch sử nộp bài">
              <SubmissionHistory
                items={serverHistory}
                activeId={tracked}
                onSelect={track}
              />
            </section>
          ) : (
            history.length > 0 && (
              <div className="history">
                <span className="soft">Các lần nộp, mới nhất trước</span>
                {history.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="mono"
                    title={id}
                    aria-pressed={id === tracked}
                    onClick={() => {
                      if (id !== tracked) track(id);
                    }}
                  >
                    {id.slice(0, 8)}
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </main>
  );
}
