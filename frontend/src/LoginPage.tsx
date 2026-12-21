import { useState, type FormEvent } from "react";

import "./account.css";
import {
  ApiError,
  activateAccount,
  errorMessage,
  startSession,
} from "./api.js";
import { parseToken, profileSession, type Session } from "./session.js";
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
  expired = false,
}: {
  expired?: boolean;
  onSignIn: (session: Session) => void;
}) {
  const [mode, setMode] = useState<"login" | "activation" | "code">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState(
    expired
      ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục."
      : "",
  );
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (mode === "code") {
      const session = parseToken(token);
      if (session) onSignIn(session);
      else
        setError(
          "Mã truy cập có dạng ta:tên, student:tên, admin:tên hoặc viewer:tên.",
        );
      return;
    }
    setPending(true);
    try {
      if (mode === "activation") {
        await activateAccount(token.trim(), password);
        choose("login");
        setNotice("Tài khoản đã kích hoạt. Bạn có thể đăng nhập.");
      } else {
        onSignIn(profileSession(await startSession(username, password)));
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 429)
        setError("Bạn đã thử quá nhiều lần. Vui lòng đợi một lát rồi thử lại.");
      else if (
        failure instanceof ApiError &&
        failure.status >= 400 &&
        failure.status < 500
      )
        setError(
          mode === "activation"
            ? "Mã kích hoạt hoặc mật khẩu không hợp lệ."
            : "Tên đăng nhập hoặc mật khẩu không đúng.",
        );
      else setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  function choose(next: typeof mode) {
    setMode(next);
    setVisible(false);
    setError("");
    setNotice("");
    setToken("");
    setPassword("");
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
          <form
            className="stack"
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            {notice && <p role="status">{notice}</p>}
            <p className="soft account-help">
              {mode === "activation"
                ? "Nhập mã kích hoạt do quản trị viên cấp để đặt mật khẩu lần đầu."
                : mode === "code"
                  ? "Dùng mã truy cập PA#3 được cấp riêng để mở phiên demo."
                  : "Đã kích hoạt? Dùng tên đăng nhập và mật khẩu. Lần đầu sử dụng? Chọn “Kích hoạt tài khoản” bên dưới."}
            </p>
            {mode === "code" && import.meta.env.DEV && (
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
            )}
            {mode === "login" ? (
              <>
                <label htmlFor="username">Tên đăng nhập</label>
                <input
                  id="username"
                  name="username"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </>
            ) : (
              <>
                <label htmlFor="token">
                  {mode === "activation" ? "Mã kích hoạt" : "Mã truy cập"}
                </label>
                <input
                  id="token"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </>
            )}
            {mode !== "code" && (
              <>
                <label htmlFor="password">Mật khẩu</label>
                <div className="password-field">
                  <input
                    id="password"
                    name="password"
                    type={visible ? "text" : "password"}
                    maxLength={mode === "activation" ? 128 : undefined}
                    aria-describedby={
                      mode === "activation" ? "password-rule" : undefined
                    }
                    required
                    minLength={mode === "activation" ? 12 : undefined}
                    autoComplete={
                      mode === "activation"
                        ? "new-password"
                        : "current-password"
                    }
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="plain"
                    aria-controls="password"
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? "Ẩn" : "Hiện"}
                    <span className="visually-hidden"> mật khẩu</span>
                  </button>
                </div>
                {mode === "activation" && (
                  <small id="password-rule">Dùng từ 12 đến 128 ký tự.</small>
                )}
              </>
            )}
            <div className="actions">
              <button className="primary" disabled={pending}>
                {pending
                  ? "Đang xử lý…"
                  : mode === "activation"
                    ? "Kích hoạt"
                    : "Đăng nhập"}
              </button>
            </div>
            {error && <ErrorText>{error}</ErrorText>}
          </form>
          {mode !== "code" && (
            <details className="account-help">
              <summary>Quên mật khẩu? Chưa có tài khoản?</summary>
              <p>
                Liên hệ quản trị viên của lớp để được cấp tài khoản hoặc hỗ trợ
                đặt lại mật khẩu.
              </p>
            </details>
          )}
          <div className="actions">
            {mode !== "login" && (
              <button
                className="plain"
                type="button"
                disabled={pending}
                onClick={() => choose("login")}
              >
                Về đăng nhập
              </button>
            )}
            {mode !== "activation" && (
              <button
                className="plain"
                type="button"
                disabled={pending}
                onClick={() => choose("activation")}
              >
                Kích hoạt tài khoản
              </button>
            )}
            {mode !== "code" && (
              <button
                className="plain"
                type="button"
                disabled={pending}
                onClick={() => choose("code")}
              >
                Dùng mã truy cập PA#3
              </button>
            )}
          </div>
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
