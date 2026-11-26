import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  readSubmission,
  submitCode,
  type Submission,
  type Verdict,
} from "./api.js";

const SAMPLE = `#include <iostream>

int main() {
    int n;
    std::cin >> n;
    std::cout << n << '\\n';
}
`;

const LIMIT = 64 * 1024;
const verdictLabels: Record<Verdict | "CE", string> = {
  AC: "Chấp nhận",
  WA: "Sai kết quả",
  TLE: "Quá thời gian",
  MLE: "Quá bộ nhớ",
  RE: "Lỗi khi chạy",
  CE: "Lỗi biên dịch",
};

export function App() {
  const [lab, setLab] = useState("demo-echo");
  const [token, setToken] = useState("student:demo-student");
  const [source, setSource] = useState(SAMPLE);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [pollError, setPollError] = useState("");
  const [tracked, setTracked] = useState<{ id: string; token: string }>();
  const [submission, setSubmission] = useState<Submission>();
  const pendingRequest = useRef<{
    lab: string;
    token: string;
    source: string;
    key: string;
  }>(undefined);
  const bytes = new TextEncoder().encode(source).length;

  useEffect(() => {
    if (!tracked) return;
    const { id, token: submissionToken } = tracked;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const next = await readSubmission(
          id,
          submissionToken,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setSubmission(next);
        setPollError("");
        if (next.status === "judged") return;
      } catch {
        if (controller.signal.aborted) return;
        setPollError("Mất kết nối. Đang thử lại…");
      }
      timeout = setTimeout(() => {
        void poll();
      }, 1000);
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [tracked]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setSendError("");
    const labId = lab.trim();
    const studentToken = token.trim();
    try {
      const pending = pendingRequest.current;
      const key =
        pending?.lab === labId &&
        pending.token === studentToken &&
        pending.source === source
          ? pending.key
          : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
              byte.toString(16).padStart(2, "0"),
            ).join("");
      pendingRequest.current = { lab: labId, token: studentToken, source, key };
      const receipt = await submitCode(labId, studentToken, source, key);
      pendingRequest.current = undefined;
      setSubmission(receipt);
      setPollError("");
      setTracked({ id: receipt.id, token: studentToken });
    } catch (error) {
      setSendError(
        error instanceof DOMException && error.name === "TimeoutError"
          ? "Máy chủ chưa phản hồi. Hãy thử gửi lại."
          : error instanceof Error
            ? error.message
            : "Không gửi được bài nộp.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="site-brand">
          <span className="brand-icon" aria-hidden="true">
            &lt;/&gt;
          </span>
          <span>LeeTKOB</span>
        </div>
      </header>
      <main>
        <div className="intro">
          <h1>Nộp bài C++</h1>
          <p>Gửi mã nguồn và theo dõi kết quả chấm của từng test.</p>
        </div>
        <div className="workspace">
          <form
            className="panel form"
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            <div className="fields">
              <label>
                Mã bài thực hành
                <input
                  required
                  value={lab}
                  onChange={(event) => setLab(event.target.value)}
                />
              </label>
              <label>
                Token sinh viên
                <input
                  required
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </label>
            </div>
            <label className="editor">
              <span className="editor-header">
                <span>Mã nguồn</span>
                <span>C++17</span>
              </span>
              <textarea
                required
                spellCheck={false}
                wrap="off"
                value={source}
                onChange={(event) => setSource(event.target.value)}
                aria-describedby="size"
              />
            </label>
            <div className="actions">
              <span id="size" className={bytes > LIMIT ? "error" : "muted"}>
                {bytes.toLocaleString("vi-VN")} B / 64 KiB
              </span>
              <button
                disabled={
                  sending ||
                  !lab.trim() ||
                  !token.trim() ||
                  !source.trim() ||
                  bytes > LIMIT
                }
              >
                {sending ? "Đang gửi…" : "Nộp bài"}
              </button>
            </div>
            {sendError && (
              <p role="alert" className="error">
                {sendError}
              </p>
            )}
          </form>
          <section className="panel results" aria-labelledby="results">
            <h2 id="results">Kết quả chấm</h2>
            <div aria-live="polite">
              {!submission && (
                <p className="muted">
                  Kết quả sẽ hiện ở đây sau khi bạn nộp bài.
                </p>
              )}
              {submission && (
                <>
                  <p
                    className={`status status-${submission.status === "judged" ? submission.result.verdict.toLowerCase() : "pending"}`}
                  >
                    {submission.status === "judged"
                      ? `${submission.result.verdict} · ${verdictLabels[submission.result.verdict]}`
                      : submission.status === "queued"
                        ? "Đang xếp hàng"
                        : "Đang chấm"}
                  </p>
                  <p className="submission-id" title={submission.id}>
                    {submission.id}
                  </p>
                  {pollError && <p className="error">{pollError}</p>}
                  {submission.status === "judged" &&
                    submission.result.tests.length > 0 && (
                      <ol className="test-list">
                        {submission.result.tests.map(({ verdict }, index) => (
                          <li key={index}>
                            <span>Test {index + 1}</span>
                            <span
                              className={
                                verdict === "AC" ? "accepted" : "error"
                              }
                              title={verdictLabels[verdict]}
                            >
                              {verdict}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                </>
              )}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
