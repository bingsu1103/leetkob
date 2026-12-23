import { useEffect, useState, type FormEvent } from "react";

import {
  errorMessage,
  listClasses,
  type Page,
  type ClassSummary,
} from "./api.js";
import { recentLabs, sessionScope, type Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

export function HomePage({ session }: { session: Session }) {
  const [lab, setLab] = useState("");
  const [classes, setClasses] = useState<Page<ClassSummary>>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const recent = recentLabs(sessionScope(session));

  useEffect(() => {
    if (session.role === "admin") return;
    const controller = new AbortController();
    void listClasses(session.token, undefined, controller.signal, cursor).then(
      (result) => {
        if (!controller.signal.aborted) {
          setClasses(result);
          setProblem("");
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setProblem(errorMessage(error));
      },
    );
    return () => controller.abort();
  }, [session.token, session.role, cursor]);

  if (session.role === "admin")
    return (
      <main className="narrow">
        <Title>Tài khoản quản trị</Title>
        <div className="actions">
          <a href="#/admin/classes">Quản lý lớp</a>
          <a href="#/admin/accounts">Quản lý tài khoản</a>
          <a href="#/ops/metrics">Vận hành</a>
        </div>
      </main>
    );

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lab.trim()) location.hash = `#/labs/${encodeURIComponent(lab.trim())}`;
  }

  return (
    <main className="narrow">
      <Title>Lớp của tôi</Title>
      {problem && <ErrorText>{problem}</ErrorText>}
      {classes?.items.length === 0 && <p>Bạn chưa tham gia lớp nào.</p>}
      {classes && classes.items.length > 0 && (
        <ul className="recent">
          {classes.items.map((item) => (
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
      <div className="actions">
        {cursor && (
          <button
            type="button"
            className="plain"
            onClick={() => setCursor(null)}
          >
            Trang đầu
          </button>
        )}
        {classes?.nextCursor && (
          <button
            type="button"
            className="plain"
            onClick={() => setCursor(classes.nextCursor)}
          >
            Trang tiếp
          </button>
        )}
      </div>
      <h2>Mở lab bằng mã</h2>
      <form className="stack" onSubmit={open}>
        <label htmlFor="lab">Mã lab</label>
        <div className="go">
          <input
            id="lab"
            required
            autoComplete="off"
            spellCheck={false}
            value={lab}
            onChange={(event) => setLab(event.target.value)}
          />
          <button className="primary">Mở lab</button>
        </div>
        <p className="soft">
          {session.role === "ta"
            ? "Mã lab hiện ra sau khi bạn tạo lab. Gửi mã đó cho sinh viên."
            : "Trợ giảng gửi mã lab cho bạn."}
        </p>
      </form>
      {recent.length > 0 && (
        <section className="stack">
          <h2>Đã mở trên máy này</h2>
          <ul className="recent">
            {recent.map((id) => (
              <li key={id}>
                <a className="mono" href={`#/labs/${encodeURIComponent(id)}`}>
                  {id}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
