import { useEffect, useState, type FormEvent } from "react";

import {
  createClass,
  createTerm,
  editTerm,
  errorMessage,
  listClasses,
  listTerms,
  type ClassSummary,
  type Term,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

export function ClassManagementPage({ session }: { session: Session }) {
  const [terms, setTerms] = useState<Term[]>();
  const [classes, setClasses] = useState<ClassSummary[]>();
  const [term, setTerm] = useState("");
  const [newTerm, setNewTerm] = useState("");
  const [newClass, setNewClass] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    void listTerms(session.token, request.signal).then(
      ({ items }) => {
        if (request.signal.aborted) return;
        setTerms(items);
        // A retry keeps the term that was already chosen.
        setTerm(
          (current) =>
            items.find((item) => item.id === current)?.id ??
            items.find((item) => item.status === "active")?.id ??
            items[0]?.id ??
            "",
        );
      },
      (reason: unknown) => {
        if (!request.signal.aborted) setLoadError(errorMessage(reason));
      },
    );
    return () => request.abort();
  }, [session.token, retry]);

  useEffect(() => {
    if (!term) return;
    const request = new AbortController();
    void listClasses(session.token, term, request.signal).then(
      ({ items }) => {
        if (!request.signal.aborted) setClasses(items);
      },
      (reason: unknown) => {
        if (!request.signal.aborted) setLoadError(errorMessage(reason));
      },
    );
    return () => request.abort();
  }, [session.token, term, retry]);

  function perform(operation: () => Promise<void>) {
    setPending(true);
    setError("");
    setStatus("");
    void operation()
      .catch((reason: unknown) => setError(errorMessage(reason)))
      .finally(() => setPending(false));
  }

  function addTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    perform(async () => {
      const created = await createTerm(session.token, newTerm);
      setTerms((current) => [...(current ?? []), created]);
      setClasses(undefined);
      setTerm(created.id);
      setNewTerm("");
      setStatus("Đã tạo học kỳ.");
    });
  }

  function addClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    perform(async () => {
      const created = await createClass(session.token, term, newClass);
      setClasses((current) => [...(current ?? []), created]);
      setNewClass("");
      setStatus("Đã tạo lớp.");
    });
  }

  const selected = terms?.find((item) => item.id === term);
  return (
    <main className="narrow stack">
      <Title>Quản lý lớp</Title>
      {error && <ErrorText>{error}</ErrorText>}
      {status && <p role="status">{status}</p>}
      {loadError && (
        <>
          <ErrorText>{loadError}</ErrorText>
          <div className="actions">
            <button
              type="button"
              className="plain"
              onClick={() => {
                setLoadError("");
                setRetry((current) => current + 1);
              }}
            >
              Thử lại
            </button>
          </div>
        </>
      )}
      <section className="stack">
        <h2>Học kỳ</h2>
        <form className="stack" onSubmit={addTerm}>
          <label htmlFor="new-term">Tên học kỳ</label>
          <div className="go">
            <input
              id="new-term"
              value={newTerm}
              onChange={(event) => setNewTerm(event.target.value)}
              maxLength={96}
              required
            />
            <button className="primary" disabled={pending}>
              Tạo học kỳ
            </button>
          </div>
        </form>
        {terms && terms.length > 0 && (
          <div className="stack">
            <label htmlFor="class-term">Chọn học kỳ</label>
            <select
              id="class-term"
              value={term}
              onChange={(event) => {
                setClasses(undefined);
                setTerm(event.target.value);
              }}
            >
              {terms.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.status === "archived" ? " (đã lưu trữ)" : ""}
                </option>
              ))}
            </select>
            {selected && (
              <div className="actions">
                <button
                  className="plain"
                  disabled={pending}
                  onClick={() =>
                    perform(async () => {
                      const saved = await editTerm(
                        session.token,
                        selected.id,
                        selected.status === "active" ? "archived" : "active",
                      );
                      setTerms((current) =>
                        current?.map((item) =>
                          item.id === saved.id ? saved : item,
                        ),
                      );
                      const next = await listClasses(session.token, saved.id);
                      setClasses(next.items);
                      setStatus("Đã cập nhật học kỳ.");
                    })
                  }
                >
                  {selected.status === "active"
                    ? "Lưu trữ học kỳ"
                    : "Mở lại học kỳ"}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
      <section className="stack">
        <h2>Danh sách lớp</h2>
        {selected?.status === "active" && (
          <form className="stack" onSubmit={addClass}>
            <label htmlFor="new-class">Tên lớp</label>
            <div className="go">
              <input
                id="new-class"
                value={newClass}
                onChange={(event) => setNewClass(event.target.value)}
                maxLength={96}
                required
              />
              <button className="primary" disabled={pending}>
                Tạo lớp
              </button>
            </div>
          </form>
        )}
        {classes?.length === 0 && <p>Học kỳ này chưa có lớp.</p>}
        {classes && classes.length > 0 && (
          <ul className="recent">
            {classes.map((item) => (
              <li key={item.id}>
                <a href={`#/classes/${encodeURIComponent(item.id)}`}>
                  {item.name}
                </a>
                {item.status === "archived" && (
                  <span className="soft"> · Đã lưu trữ</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {!terms && !loadError && <p role="status">Đang tải học kỳ…</p>}
        {terms?.length === 0 && (
          <p>Chưa có học kỳ. Tạo học kỳ trước khi thêm lớp.</p>
        )}
        {term && !classes && !loadError && (
          <p role="status">Đang tải danh sách lớp…</p>
        )}
      </section>
    </main>
  );
}
