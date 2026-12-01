import { useEffect, useState } from "react";

import {
  errorMessage,
  listLabSubmissions,
  listMySubmissions,
  type MySubmissionSummary,
  type Page,
} from "./api.js";
import { sessionScope, type Session } from "./session.js";
import { SubmissionHistory } from "./SubmissionHistory.js";
import { ErrorText, Title } from "./ui.js";

interface HistoryLocation {
  session: Session;
  labId?: string | undefined;
}

type LoadState = { key: string } & (
  | { page: Page<MySubmissionSummary> }
  | { error: string }
);

export function MySubmissionsPage(props: HistoryLocation) {
  return (
    <SubmissionPage
      key={JSON.stringify([sessionScope(props.session), props.labId])}
      {...props}
    />
  );
}

function SubmissionPage({ session, labId }: HistoryLocation) {
  const [cursor, setCursor] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<LoadState>();
  const requestKey = JSON.stringify([cursor, retry]);
  const current = state?.key === requestKey ? state : undefined;
  const result = current && "page" in current ? current.page : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const pending = labId
      ? listLabSubmissions(session.token, labId, cursor, controller.signal)
      : listMySubmissions(
          session.token,
          cursor ? { cursor } : {},
          controller.signal,
        );
    void pending.then(
      (page) => {
        if (!controller.signal.aborted) setState({ key: requestKey, page });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ key: requestKey, error: errorMessage(error) });
        }
      },
    );
    return () => controller.abort();
  }, [cursor, labId, requestKey, session.token]);

  return (
    <main className="narrow stack">
      <Title>Lịch sử nộp bài</Title>
      <div className="actions">
        {labId ? (
          <>
            <a href={`#/labs/${encodeURIComponent(labId)}`}>Về lab</a>
            <a href="#/me/submissions">Tất cả bài nộp</a>
          </>
        ) : (
          <a href="#/">Lớp của tôi</a>
        )}
      </div>
      {!current && <p role="status">Đang tải bài nộp…</p>}
      {current && "error" in current && (
        <>
          <ErrorText>{current.error}</ErrorText>
          <button
            className="plain"
            type="button"
            onClick={() => setRetry(retry + 1)}
          >
            Thử lại
          </button>
        </>
      )}
      {result && <SubmissionHistory items={result.items} />}
      <div className="actions">
        {cursor && (
          <button
            className="plain"
            type="button"
            onClick={() => setCursor(null)}
          >
            Trang đầu
          </button>
        )}
        {result?.nextCursor && (
          <button
            className="plain"
            type="button"
            onClick={() => setCursor(result.nextCursor)}
          >
            Trang tiếp
          </button>
        )}
      </div>
    </main>
  );
}
