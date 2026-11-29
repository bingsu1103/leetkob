import { useState, type FormEvent } from "react";

import { recentLabs, type Session } from "./session.js";
import { Title } from "./ui.js";

export function HomePage({ session }: { session: Session }) {
  const [lab, setLab] = useState("");
  const recent = recentLabs(session.token);

  if (session.role === "admin")
    return (
      <main className="narrow">
        <Title>Tài khoản quản trị</Title>
        <p className="lead">
          Vai trò này chưa có thao tác nào. Đăng nhập bằng trợ giảng để tạo và
          duyệt lab, hoặc sinh viên để nộp bài.
        </p>
      </main>
    );

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lab.trim()) location.hash = `#/labs/${encodeURIComponent(lab.trim())}`;
  }

  return (
    <main className="narrow">
      <Title>Mở lab</Title>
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
