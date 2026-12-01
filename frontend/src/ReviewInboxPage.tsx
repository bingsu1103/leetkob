import { useEffect, useState } from "react";

import { errorMessage, listReviewTasks, readTaDashboard } from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

type TaskPage = Awaited<ReturnType<typeof listReviewTasks>>;
type Dashboard = Awaited<ReturnType<typeof readTaDashboard>>;
type State = "pending" | "unsure" | "reviewed";

const stateLabels: Record<State, string> = {
  pending: "Chưa duyệt",
  unsure: "Chưa chắc chắn",
  reviewed: "Đã duyệt",
};

function stateOf(value: string | null): State | "" {
  if (value === "all") return "";
  return value === "unsure" || value === "reviewed" ? value : "pending";
}

function filtersInUrl() {
  const query = new URLSearchParams(location.hash.split("?")[1]);
  return {
    classId: query.get("classId") ?? "",
    state: stateOf(query.get("state")),
  };
}

export function ReviewInboxPage({ session }: { session: Session }) {
  const [filters, setFilters] = useState(filtersInUrl);
  const [context, setContext] = useState<Dashboard>();
  const [page, setPage] = useState<TaskPage>();
  const [cursors, setCursors] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const cursor = cursors.at(-1);

  useEffect(() => {
    const controller = new AbortController();
    void readTaDashboard(session.token, controller.signal).then(
      (dashboard) => {
        if (!controller.signal.aborted) setContext(dashboard);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [session.token, session.accountId]);

  useEffect(() => {
    const controller = new AbortController();
    void listReviewTasks(
      session.token,
      {
        ...(filters.classId ? { classId: filters.classId } : {}),
        ...(filters.state ? { state: filters.state } : {}),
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
  }, [session.token, session.accountId, filters, cursor, attempt]);

  function resetPage() {
    setPage(undefined);
    setError("");
  }

  function changeFilters(next: typeof filters) {
    const query = new URLSearchParams();
    if (next.classId) query.set("classId", next.classId);
    query.set("state", next.state || "all");
    history.replaceState(null, "", `#/review-tasks?${query}`);
    resetPage();
    setCursors([]);
    setFilters(next);
  }

  return (
    <main className="narrow stack">
      <Title>Cần duyệt</Title>
      <div className="actions">
        <label>
          Lớp{" "}
          <select
            value={filters.classId}
            onChange={(event) =>
              changeFilters({ ...filters, classId: event.target.value })
            }
          >
            <option value="">Tất cả lớp</option>
            {context?.classes.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Trạng thái{" "}
          <select
            value={filters.state || "all"}
            onChange={(event) =>
              changeFilters({ ...filters, state: stateOf(event.target.value) })
            }
          >
            <option value="pending">Chưa duyệt</option>
            <option value="unsure">Chưa chắc chắn</option>
            <option value="reviewed">Đã duyệt</option>
            <option value="all">Tất cả trạng thái</option>
          </select>
        </label>
      </div>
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
        <p role="status">Đang tải mục cần duyệt…</p>
      ) : (
        <>
          {page.items.length === 0 ? (
            <p>
              {filters.classId || filters.state !== "pending"
                ? "Không có mục phù hợp với bộ lọc."
                : "Không có mục cần duyệt."}
            </p>
          ) : (
            <ul className="stack">
              {page.items.map((item) => {
                const query = new URLSearchParams({
                  submission: item.submissionId,
                  constraint: item.constraintId,
                });
                return (
                  <li key={`${item.submissionId}/${item.constraintId}`}>
                    <strong>
                      {context?.countsByLab.find(
                        (lab) => lab.labId === item.labId,
                      )?.title ?? item.labId}
                    </strong>
                    <span className="soft block">
                      {stateLabels[item.state]} ·{" "}
                      {item.required ? "Bắt buộc" : "Tùy chọn"}
                    </span>
                    <span className="block">{item.constraintId}</span>
                    <a
                      href={`#/labs/${encodeURIComponent(item.labId)}?${query}`}
                    >
                      Xem bằng chứng
                    </a>
                  </li>
                );
              })}
            </ul>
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
