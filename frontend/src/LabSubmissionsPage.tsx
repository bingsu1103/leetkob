import { useEffect, useState } from "react";

import { errorMessage, readLabSubmissionOverview } from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

type Overview = Awaited<ReturnType<typeof readLabSubmissionOverview>>;
const verdicts = ["AC", "WA", "TLE", "MLE", "RE", "CE"] as const;
type Verdict = (typeof verdicts)[number];

export function LabSubmissionsPage({
  session,
  labId,
}: {
  session: Session;
  labId: string;
}) {
  const [verdict, setVerdict] = useState<Verdict | "">("");
  const [page, setPage] = useState<Overview>();
  const [cursors, setCursors] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const cursor = cursors.at(-1);
  const labUrl = `#/labs/${encodeURIComponent(labId)}`;

  useEffect(() => {
    const controller = new AbortController();
    void readLabSubmissionOverview(
      session.token,
      labId,
      {
        ...(verdict ? { verdict } : {}),
        ...(cursor ? { cursor } : {}),
      },
      controller.signal,
    ).then(
      (next) => {
        if (!controller.signal.aborted) setPage(next);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(reason));
      },
    );
    return () => controller.abort();
  }, [session.token, session.accountId, labId, verdict, cursor, attempt]);

  function resetPage() {
    setPage(undefined);
    setError("");
  }

  return (
    <main className="narrow stack">
      <Title>Bài nộp của lớp</Title>
      <a href={labUrl}>Về lab</a>
      <label>
        Kết quả{" "}
        <select
          value={verdict}
          onChange={(event) => {
            resetPage();
            setCursors([]);
            setVerdict(
              verdicts.find((value) => value === event.target.value) ?? "",
            );
          }}
        >
          <option value="">Tất cả kết quả</option>
          {verdicts.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      {error ? (
        <>
          <ErrorText>{error}</ErrorText>
          <button
            className="plain"
            onClick={() => {
              resetPage();
              setAttempt((value) => value + 1);
            }}
          >
            Thử lại
          </button>
        </>
      ) : !page ? (
        <p role="status">Đang tải bài nộp…</p>
      ) : (
        <>
          <dl className="actions" aria-label="Thống kê bài nộp">
            <div>
              <dt>Sĩ số</dt>
              <dd>{page.roster.total}</dd>
            </div>
            <div>
              <dt>Đã nộp</dt>
              <dd>{page.roster.submitted}</dd>
            </div>
            <div>
              <dt>Chưa nộp</dt>
              <dd>{page.roster.missing}</dd>
            </div>
          </dl>
          {page.items.length === 0 ? (
            <p>
              {verdict
                ? "Không có bài nộp với kết quả này."
                : "Chưa có bài nộp."}
            </p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Sinh viên</th>
                  <th scope="col">Kết quả</th>
                  <th scope="col">Lần nộp</th>
                  <th scope="col">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((item) => (
                  <tr key={item.submissionId}>
                    <th scope="row">{item.studentId}</th>
                    <td>
                      {item.verdict ??
                        (item.status === "queued"
                          ? "Đang xếp hàng"
                          : "Đang chấm")}
                    </td>
                    <td>{item.counted ? "Tính điểm" : "Lần trước"}</td>
                    <td>
                      {item.status === "judged" && (
                        <a
                          href={`${labUrl}?${new URLSearchParams({ submission: item.submissionId })}`}
                        >
                          {item.counted
                            ? "Mở lần nộp hiện tại"
                            : "Mở lần nộp trước"}
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="actions">
            {cursors.length > 0 && (
              <button
                className="plain"
                onClick={() => {
                  resetPage();
                  setCursors(cursors.slice(0, -1));
                }}
              >
                Trang trước
              </button>
            )}
            {page.nextCursor && (
              <button
                className="plain"
                onClick={() => {
                  if (!page.nextCursor) return;
                  resetPage();
                  setCursors([...cursors, page.nextCursor]);
                }}
              >
                Trang sau
              </button>
            )}
          </div>
        </>
      )}
    </main>
  );
}
