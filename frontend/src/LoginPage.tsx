import { useState, type FormEvent } from "react";

import { parseToken, type Session } from "./session.js";
import { CodeLine, ErrorText, Underlined } from "./ui.js";

const accounts = [
  ["ta:demo-ta", "Trợ giảng"],
  ["ta:demo-other-ta", "Trợ giảng lớp khác"],
  ["student:demo-student", "Sinh viên"],
  ["student:demo-other-student", "Sinh viên"],
  ["admin:demo-admin", "Quản trị"],
] as const;

const example = [
  "void mergeSort(Vec& a, int l, int r) {",
  "    if (r - l < 2) return;",
  "    int m = (l + r) / 2;",
  "    mergeSort(a, l, m);",
  "    mergeSort(a, m, r);",
  "    std::sort(a.begin() + l, a.begin() + r);",
];

export function LoginPage({
  onSignIn,
}: {
  onSignIn: (session: Session) => void;
}) {
  const [token, setToken] = useState<string>(accounts[0][0]);
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = parseToken(token);
    if (session) onSignIn(session);
    else setError("Mã truy cập có dạng ta:tên, student:tên hoặc admin:tên.");
  }

  return (
    <>
      <header className="top">
        <span className="logo">LeeTKOB</span>
      </header>
      <main className="hero">
        <section>
          <h1>
            Mỗi điểm trừ
            <br />
            đều có <Underlined>bằng chứng</Underlined>
          </h1>
          <p className="lead">
            Soát ràng buộc trên bài C++ đã được chấp nhận. Trợ giảng xem từng
            dòng code rồi mới quyết định.
          </p>
          <form onSubmit={submit}>
            <fieldset>
              <legend>Chọn tài khoản demo</legend>
              <div className="accounts">
                {accounts.map(([value, role]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={token === value}
                    onClick={() => setToken(value)}
                  >
                    {value.split(":")[1]} <span className="soft">{role}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <label htmlFor="token">Mã truy cập</label>
            <div className="go">
              <input
                id="token"
                required
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
              <button className="primary">Đăng nhập</button>
            </div>
            {error && <ErrorText>{error}</ErrorText>}
          </form>
        </section>
        <div className="device" aria-hidden="true">
          <p className="device-title">Ví dụ một bài được duyệt</p>
          {example.map((line, index) => (
            <CodeLine
              key={line}
              number={index + 5}
              marked={index === example.length - 1}
            >
              {line}
            </CodeLine>
          ))}
          <div className="device-note">
            <span className="mark">−3</span>
            <div>
              <strong>
                Do not use <code>std::sort</code>
              </strong>
              <p className="soft">Bằng chứng ở dòng 10</p>
            </div>
          </div>
          <CodeLine number={11}>{"}"}</CodeLine>
          <CodeLine number={12}>{""}</CodeLine>
          <CodeLine number={13}>{"int main() {"}</CodeLine>
        </div>
      </main>
    </>
  );
}
