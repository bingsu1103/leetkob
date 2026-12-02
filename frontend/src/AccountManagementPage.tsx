import { useEffect, useState, type FormEvent } from "react";

import {
  addAccount,
  changeAccount,
  errorMessage,
  listAccounts,
  linkLegacyAccount,
  revokeAccountSessions,
  type Account,
  type Page,
} from "./api.js";
import { roleLabels, type Session } from "./session.js";
import { ErrorText, formatTime, Title } from "./ui.js";

export function AccountManagementPage({ session }: { session: Session }) {
  const [result, setResult] = useState<Page<Account>>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [problem, setProblem] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState<{
    activationCode: string;
    expiresAt: string;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    void listAccounts(session.token, cursor, controller.signal).then(
      setResult,
      (failure: unknown) => {
        if (!controller.signal.aborted) setProblem(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [session.token, cursor, reload]);

  async function complete(action: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    setStatus("");
    setInvitation(undefined);
    try {
      await action();
    } catch (failure) {
      setProblem(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const role = fields.get("role");
    const username = fields.get("username");
    const displayName = fields.get("displayName");
    if (role !== "admin" && role !== "ta" && role !== "student") return;
    if (typeof username !== "string" || typeof displayName !== "string") return;
    void complete(async () => {
      const next = await addAccount(session.token, {
        username,
        displayName,
        role,
      });
      setInvitation({
        activationCode: next.activationCode,
        expiresAt: next.expiresAt,
      });
      setStatus("Đã tạo tài khoản.");
      form.reset();
      setCursor(null);
      setReload((current) => current + 1);
    });
  }

  function update(
    account: Account,
    patch: Partial<Pick<Account, "active" | "role">>,
  ) {
    void complete(async () => {
      const saved = await changeAccount(session.token, account.id, patch);
      setResult(
        (current) =>
          current && {
            ...current,
            items: current.items.map((item) =>
              item.id === saved.id ? saved : item,
            ),
          },
      );
      setStatus("Đã cập nhật tài khoản.");
    });
  }

  function revoke(account: Account) {
    void complete(async () => {
      await revokeAccountSessions(session.token, account.id);
      setStatus(`Đã thu hồi phiên của ${account.displayName}.`);
    });
  }

  return (
    <main className="narrow stack">
      <Title>Quản lý tài khoản</Title>
      <section className="stack">
        <h2>Tạo tài khoản</h2>
        <form className="stack" onSubmit={create}>
          <label htmlFor="new-username">Tên đăng nhập</label>
          <input
            id="new-username"
            name="username"
            required
            minLength={3}
            maxLength={64}
          />
          <label htmlFor="display-name">Tên hiển thị</label>
          <input id="display-name" name="displayName" required maxLength={96} />
          <label htmlFor="new-role">Vai trò</label>
          <select id="new-role" name="role" defaultValue="student">
            <option value="student">Sinh viên</option>
            <option value="ta">Trợ giảng</option>
            <option value="admin">Quản trị</option>
          </select>
          <div className="actions">
            <button className="primary" disabled={busy}>
              Tạo tài khoản
            </button>
          </div>
        </form>
        {invitation && (
          <p role="status">
            Mã kích hoạt dùng một lần, hết hạn lúc{" "}
            {formatTime(invitation.expiresAt)}.{" "}
            <code>{invitation.activationCode}</code>
          </p>
        )}
      </section>
      {problem && <ErrorText>{problem}</ErrorText>}
      {status && <p role="status">{status}</p>}
      <section className="stack" aria-label="Danh sách tài khoản">
        {result?.items.length === 0 && <p>Chưa có tài khoản.</p>}
        {!result && !problem && <p role="status">Đang tải tài khoản…</p>}
        <ul className="recent">
          {result?.items.map((account) => (
            <li key={account.id}>
              <div className="stack">
                <strong>{account.displayName}</strong>
                <span className="soft">
                  {account.username} ·{" "}
                  {account.active
                    ? account.activated
                      ? "Đang hoạt động"
                      : "Chờ kích hoạt"
                    : "Đã khóa"}
                </span>
                <label>
                  Vai trò của {account.displayName}
                  <select
                    value={account.role}
                    disabled={busy || account.id === session.accountId}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (
                        next === "admin" ||
                        next === "ta" ||
                        next === "student"
                      )
                        update(account, { role: next });
                    }}
                  >
                    {Object.entries(roleLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="actions">
                  <button
                    type="button"
                    className="plain"
                    disabled={busy || account.id === session.accountId}
                    onClick={() => update(account, { active: !account.active })}
                  >
                    {account.active ? "Khóa tài khoản" : "Mở khóa tài khoản"}
                  </button>
                  <button
                    type="button"
                    className="plain"
                    disabled={busy}
                    onClick={() => revoke(account)}
                  >
                    Thu hồi phiên
                  </button>
                </div>
                {account.role !== "admin" && (
                  <details>
                    <summary>Liên kết mã PA#3</summary>
                    <form
                      className="stack"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = event.currentTarget;
                        const value = new FormData(form).get("legacy-id");
                        if (typeof value !== "string" || !value.trim()) return;
                        void complete(async () => {
                          await linkLegacyAccount(
                            session.token,
                            account.id,
                            value.trim(),
                          );
                          form.reset();
                          setStatus("Đã liên kết định danh PA#3.");
                        });
                      }}
                    >
                      <label>
                        Mã định danh cũ{" "}
                        <input name="legacy-id" required maxLength={128} />
                      </label>
                      <div className="actions">
                        <button className="plain" disabled={busy}>
                          Liên kết
                        </button>
                      </div>
                    </form>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="actions">
          {cursor && (
            <button className="plain" onClick={() => setCursor(null)}>
              Trang đầu
            </button>
          )}
          {result?.nextCursor && (
            <button
              className="plain"
              onClick={() => setCursor(result.nextCursor)}
            >
              Trang tiếp
            </button>
          )}
          {!result && problem && (
            <button
              className="plain"
              onClick={() => {
                setProblem("");
                setReload((current) => current + 1);
              }}
            >
              Thử lại
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
