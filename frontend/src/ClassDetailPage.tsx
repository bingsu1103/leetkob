import { useEffect, useState } from "react";

import {
  classMembers,
  editClass,
  editClassMember,
  errorMessage,
  listAccounts,
  readClass,
  type Account,
  type ClassMember,
  type ClassSummary,
  type Page,
} from "./api.js";
import { RosterPage } from "./RosterPage.js";
import { roleLabels, type Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

async function collectPages<T>(
  read: (cursor: string | null) => Promise<Page<T>>,
  signal: AbortSignal,
) {
  const entries: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await read(cursor);
    signal.throwIfAborted();
    entries.push(...page.items);
    cursor = page.nextCursor;
    if (cursor !== null) {
      if (seen.has(cursor))
        throw new Error("The server repeated a page cursor");
      seen.add(cursor);
    }
  } while (cursor);
  return entries;
}

export function ClassDetailPage({
  id,
  session,
}: {
  id: string;
  session: Session;
}) {
  const { token, role } = session;
  const [entry, setEntry] = useState<ClassSummary>();
  const [members, setMembers] = useState<Page<ClassMember>>();
  const [memberCursors, setMemberCursors] = useState<string[]>([]);
  const [memberError, setMemberError] = useState("");
  const [memberRetry, setMemberRetry] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>();
  const [candidateError, setCandidateError] = useState("");
  const [candidateRetry, setCandidateRetry] = useState(0);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const memberCursor = memberCursors.at(-1) ?? null;
  const nextMemberCursor = members?.nextCursor;
  const hasSelectedCandidate = accounts?.some(
    (account) => account.id === selected,
  );

  useEffect(() => {
    const controller = new AbortController();
    void readClass(token, id, controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setEntry(value);
        setName(value.name);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [token, id]);

  useEffect(() => {
    if (role === "student") return;
    const controller = new AbortController();
    void classMembers(token, id, controller.signal, memberCursor).then(
      (page) => {
        if (!controller.signal.aborted) {
          setMembers(page);
          setMemberError("");
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setMemberError(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [token, role, id, memberCursor, memberRetry, refresh]);

  useEffect(() => {
    if (role !== "admin") return;
    const controller = new AbortController();
    const { signal } = controller;
    setAccounts(undefined);
    setCandidateError("");
    // The assignment picker checks all memberships while the table loads its current page.
    void Promise.all([
      collectPages((cursor) => listAccounts(token, cursor, signal), signal),
      collectPages((cursor) => classMembers(token, id, signal, cursor), signal),
    ]).then(
      ([available, assigned]) => {
        if (!signal.aborted) {
          const assignedIds = new Set(assigned.map((member) => member.id));
          setAccounts(
            available.filter(
              (item) =>
                item.role === "ta" && item.active && !assignedIds.has(item.id),
            ),
          );
        }
      },
      (failure: unknown) => {
        if (!signal.aborted) {
          setCandidateError(errorMessage(failure));
          controller.abort();
        }
      },
    );
    return () => controller.abort();
  }, [token, role, id, candidateRetry, refresh]);

  function resetRoster() {
    setMemberCursors([]);
    setMembers(undefined);
    setMemberError("");
    setSelected("");
    setAccounts(undefined);
    setRefresh((count) => count + 1);
  }

  function navigateRoster(cursor?: string) {
    setMembers(undefined);
    setMemberError("");
    setMemberCursors((prior) =>
      cursor ? [...prior, cursor] : prior.slice(0, -1),
    );
  }

  function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    void action()
      .catch((failure: unknown) => setError(errorMessage(failure)))
      .finally(() => setBusy(false));
  }

  if (!entry)
    return (
      <main className="narrow">
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <p role="status">Đang tải lớp…</p>
        )}
      </main>
    );
  const editable = entry.status === "active";
  return (
    <main className="narrow stack">
      <Title>{entry.name}</Title>
      <p className="soft">{editable ? "Đang hoạt động" : "Đã lưu trữ"}</p>
      {error && <ErrorText>{error}</ErrorText>}
      {notice && <p role="status">{notice}</p>}
      <div className="actions">
        <a href={`#/classes/${encodeURIComponent(id)}/labs`}>Danh sách lab</a>
        {role === "ta" && (
          <>
            <a href={`#/classes/${encodeURIComponent(id)}/gradebook`}>
              Sổ điểm
            </a>
            <a href={`#/classes/${encodeURIComponent(id)}/appeals`}>
              Khiếu nại
            </a>
          </>
        )}
        {role === "ta" && editable && (
          <a href={`#/classes/${encodeURIComponent(id)}/new`}>Tạo lab</a>
        )}
      </div>
      {role === "admin" && (
        <section className="stack">
          <h2>Cài đặt lớp</h2>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              perform(async () => {
                setEntry(await editClass(token, id, { name }));
                setNotice("Đã lưu tên lớp.");
              });
            }}
          >
            <label htmlFor="edit-class-name">Tên lớp</label>
            <div className="go">
              <input
                id="edit-class-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={96}
              />
              <button className="primary" disabled={busy}>
                Lưu tên lớp
              </button>
            </div>
          </form>
          <div className="actions">
            <button
              className="plain"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  setEntry(
                    await editClass(token, id, {
                      status: editable ? "archived" : "active",
                    }),
                  );
                  setNotice("Đã cập nhật lớp.");
                })
              }
            >
              {editable ? "Lưu trữ lớp" : "Mở lại lớp"}
            </button>
          </div>
          {editable && (
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (!hasSelectedCandidate) return;
                perform(async () => {
                  await editClassMember(token, id, selected, "ta", true);
                  resetRoster();
                  setNotice("Đã gán trợ giảng.");
                });
              }}
            >
              <label htmlFor="assign-ta">Gán trợ giảng</label>
              <div className="go">
                <select
                  id="assign-ta"
                  value={selected}
                  disabled={!accounts}
                  onChange={(event) => setSelected(event.target.value)}
                  required
                >
                  <option value="">Chọn trợ giảng</option>
                  {accounts?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.displayName}
                    </option>
                  ))}
                </select>
                <button
                  className="primary"
                  disabled={busy || !hasSelectedCandidate}
                >
                  Gán trợ giảng
                </button>
              </div>
              {candidateError ? (
                <>
                  <ErrorText>{candidateError}</ErrorText>
                  <button
                    className="plain"
                    type="button"
                    onClick={() => setCandidateRetry((count) => count + 1)}
                  >
                    Thử lại danh sách trợ giảng
                  </button>
                </>
              ) : !accounts ? (
                <p role="status">Đang tải trợ giảng…</p>
              ) : null}
            </form>
          )}
        </section>
      )}
      {role !== "student" && (
        <section className="stack">
          <h2>Thành viên</h2>
          {memberError ? (
            <>
              <ErrorText>{memberError}</ErrorText>
              <button
                className="plain"
                type="button"
                onClick={() => {
                  setMemberError("");
                  setMemberRetry((count) => count + 1);
                }}
              >
                Thử lại danh sách thành viên
              </button>
            </>
          ) : !members ? (
            <p role="status">Đang tải thành viên…</p>
          ) : members.items.length === 0 ? (
            <p>Chưa có thành viên.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Thành viên</th>
                  <th>Vai trò</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {members.items.map((member) => (
                  <tr key={member.role + ":" + member.id}>
                    <td>{member.displayName}</td>
                    <td>{roleLabels[member.role]}</td>
                    <td>
                      {editable &&
                        (member.role === "student" || role === "admin") && (
                          <button
                            className="plain"
                            disabled={busy}
                            onClick={() =>
                              perform(async () => {
                                await editClassMember(
                                  token,
                                  id,
                                  member.id,
                                  member.role,
                                  false,
                                );
                                resetRoster();
                                setNotice("Đã cập nhật thành viên.");
                              })
                            }
                          >
                            Xóa khỏi lớp
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(memberCursors.length > 0 || nextMemberCursor) && (
            <nav className="actions" aria-label="Trang thành viên">
              {memberCursors.length > 0 && (
                <button
                  className="plain"
                  type="button"
                  onClick={() => navigateRoster()}
                >
                  Trang trước
                </button>
              )}
              {nextMemberCursor && (
                <button
                  className="plain"
                  type="button"
                  onClick={() => navigateRoster(nextMemberCursor)}
                >
                  Trang tiếp theo
                </button>
              )}
            </nav>
          )}
          {editable && (
            <RosterPage session={session} classId={id} updated={resetRoster} />
          )}
        </section>
      )}
    </main>
  );
}
