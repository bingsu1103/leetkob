import { useEffect, useRef, useState } from "react";

import {
  errorMessage,
  listNotifications,
  markNotificationRead,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, Title } from "./ui.js";

type NotificationPage = Awaited<ReturnType<typeof listNotifications>>;
type Notification = NotificationPage["items"][number];

const labels: Record<Notification["kind"], string> = {
  "lab.published": "Điểm lab đã được công bố",
  "appeal.resolved": "Khiếu nại đã được giải quyết",
  "lab-deadline-reminder": "Sắp hết hạn nộp bài",
  "appeal-deadline-reminder": "Sắp hết hạn khiếu nại",
};

function NotificationLink({ target }: { target: Notification["target"] }) {
  if (!target || (target.kind === "appeal" && !target.appealId))
    return <span className="soft">Bạn không còn quyền mở nội dung này.</span>;
  if (target.kind === "appeal" && target.appealId)
    return (
      <a href={`#/appeals/${encodeURIComponent(target.appealId)}`}>
        Mở khiếu nại
      </a>
    );
  return (
    <a href={`#/labs/${encodeURIComponent(target.labId)}`}>
      {target.kind === "grade" ? "Mở điểm lab" : "Mở lab"}
    </a>
  );
}

export function NotificationInboxPage({
  session,
  onUnreadCountChange,
}: {
  session: Session;
  onUnreadCountChange?: (count: number) => void;
}) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [cursors, setCursors] = useState<string[]>([]);
  const [page, setPage] = useState<NotificationPage>();
  const [error, setError] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const mutation = useRef<AbortController | null>(null);
  const cursor = cursors.at(-1);

  useEffect(() => {
    const controller = new AbortController();
    void listNotifications(
      session.token,
      unreadOnly,
      cursor,
      controller.signal,
    ).then(
      (next) => {
        if (controller.signal.aborted) return;
        setPage(next);
        onUnreadCountChange?.(next.unreadCount);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(reason));
      },
    );
    return () => controller.abort();
  }, [
    session.token,
    session.accountId,
    unreadOnly,
    cursor,
    attempt,
    onUnreadCountChange,
  ]);

  useEffect(
    () => () => mutation.current?.abort(),
    [session.token, session.accountId],
  );

  function resetPage() {
    setPage(undefined);
    setError("");
    setMutationError("");
  }

  async function markRead(item: Notification) {
    if (!page || mutation.current || item.readAt !== null) return;
    const controller = new AbortController();
    mutation.current = controller;
    setPending(true);
    setMutationError("");
    try {
      const updated = await markNotificationRead(
        session.token,
        item.id,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const unreadCount = Math.max(0, page.unreadCount - 1);
      const items = unreadOnly
        ? page.items.filter((entry) => entry.id !== item.id)
        : page.items.map((entry) => (entry.id === item.id ? updated : entry));
      setPage({ ...page, unreadCount, items });
      onUnreadCountChange?.(unreadCount);
    } catch (reason) {
      if (!controller.signal.aborted) setMutationError(errorMessage(reason));
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <main className="narrow stack">
      <Title>Thông báo</Title>
      <div className="actions">
        {page && <p role="status">{page.unreadCount} chưa đọc</p>}
        <label>
          <input
            type="checkbox"
            checked={unreadOnly}
            disabled={pending}
            onChange={(event) => {
              resetPage();
              setCursors([]);
              setUnreadOnly(event.target.checked);
            }}
          />
          Chỉ hiện chưa đọc
        </label>
      </div>
      {mutationError && <ErrorText>{mutationError}</ErrorText>}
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
        <p role="status">Đang tải thông báo…</p>
      ) : (
        <>
          {page.items.length === 0 ? (
            <p>
              {unreadOnly
                ? "Không có thông báo chưa đọc."
                : "Chưa có thông báo."}
            </p>
          ) : (
            <ul className="stack">
              {page.items.map((item) => (
                <li key={item.id}>
                  <strong>{labels[item.kind]}</strong>
                  <time className="soft block" dateTime={item.createdAt}>
                    {formatTime(item.createdAt)}
                  </time>
                  <div className="actions">
                    <NotificationLink target={item.target} />
                    {item.readAt === null && (
                      <button
                        className="plain"
                        disabled={pending}
                        onClick={() => void markRead(item)}
                      >
                        Đánh dấu đã đọc
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="actions">
            {cursors.length > 0 && (
              <button
                className="plain"
                disabled={pending}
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
                disabled={pending}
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
