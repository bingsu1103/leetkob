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
  type Role,
} from "./api.js";
import { roleLabels, type Session } from "./session.js";
import { ConfirmDialog, ErrorText, formatExactTime, Title } from "./ui.js";

const roles = ["ta", "student", "admin"] as const satisfies readonly Role[];
const statusLabels = {
  active: "Đang hoạt động",
  waiting: "Chờ kích hoạt",
  locked: "Đã khóa",
};
type Status = keyof typeof statusLabels;
type Change = { account: Account } & ({ role: Role } | { active: false });

const isRole = (value: string): value is Role =>
  roles.some((role) => role === value);

function statusOf({ active, activated }: Account): Status {
  if (!active) return "locked";
  return activated ? "active" : "waiting";
}

export function AccountManagementPage({ session }: { session: Session }) {
  const [loaded, setLoaded] = useState<{ key: string; page: Page<Account> }>();
  const [failed, setFailed] = useState<{ key: string; problem: string }>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [problem, setProblem] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState<Change>();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [state, setState] = useState<Status | "">("");
  const [invitation, setInvitation] = useState<{
    activationCode: string;
    expiresAt: string;
  }>();

  const key = JSON.stringify([cursor, reload]);
  // The previous page stays readable while another loads or fails.
  const result = loaded?.page;
  const loadProblem = failed?.key === key ? failed.problem : "";
  const loading = loaded?.key !== key && !loadProblem;

  useEffect(() => {
    const controller = new AbortController();
    void listAccounts(session.token, cursor, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted) setLoaded({ key, page });
      },
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setFailed({ key, problem: errorMessage(failure) });
      },
    );
    return () => controller.abort();
  }, [session.token, cursor, key]);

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
    const newRole = fields.get("role");
    const username = fields.get("username");
    const displayName = fields.get("displayName");
    if (typeof newRole !== "string" || !isRole(newRole)) return;
    if (typeof username !== "string" || typeof displayName !== "string") return;
    void complete(async () => {
      const next = await addAccount(session.token, {
        username,
        displayName,
        role: newRole,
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
    done: string,
  ) {
    return complete(async () => {
      const saved = await changeAccount(session.token, account.id, patch);
      setLoaded(
        (current) =>
          current && {
            ...current,
            page: {
              ...current.page,
              items: current.page.items.map((item) =>
                item.id === saved.id ? saved : item,
              ),
            },
          },
      );
      setStatus(done);
    });
  }

  function confirmChange() {
    if (!change || busy) return;
    const { account } = change;
    const saving =
      "role" in change
        ? update(
            account,
            { role: change.role },
            `Đã đổi vai trò của ${account.displayName} thành ${roleLabels[change.role]}.`,
          )
        : update(
            account,
            { active: false },
            `Đã khóa tài khoản của ${account.displayName}.`,
          );
    void saving.finally(() => setChange(undefined));
  }

  function revoke(account: Account) {
    void complete(async () => {
      await revokeAccountSessions(session.token, account.id);
      setStatus(`Đã thu hồi phiên của ${account.displayName}.`);
    });
  }

  // The open dialog already blocks the page. Its opener stays enabled so that
  // the focus can return to it.
  const locked = busy && !change;
  const accounts = result?.items ?? [];
  const needle = search.trim().toLocaleLowerCase("vi");
  const visible = accounts.filter(
    (account) =>
      (!role || account.role === role) &&
      (!state || statusOf(account) === state) &&
      [account.username, account.displayName].some((name) =>
        name.toLocaleLowerCase("vi").includes(needle),
      ),
  );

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
            {formatExactTime(invitation.expiresAt)}.{" "}
            <code>{invitation.activationCode}</code>
          </p>
        )}
      </section>
      {problem && <ErrorText>{problem}</ErrorText>}
      {status && <p role="status">{status}</p>}
      <section className="stack" aria-label="Danh sách tài khoản">
        {result?.items.length === 0 && <p>Chưa có tài khoản.</p>}
        {loading && <p role="status">Đang tải tài khoản…</p>}
        {loadProblem && (
          <>
            <ErrorText>{loadProblem}</ErrorText>
            <div className="actions">
              <button
                type="button"
                className="plain"
                onClick={() => setReload((current) => current + 1)}
              >
                Thử lại
              </button>
            </div>
          </>
        )}
        {accounts.length > 0 && (
          <>
            <dl
              className="stats"
              role="group"
              aria-label="Số tài khoản trong trang này"
            >
              {Object.entries(statusLabels).map(([value, label]) => (
                <div key={value}>
                  <dt>{label}</dt>
                  <dd>
                    {accounts.filter((item) => statusOf(item) === value).length}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="account-filters">
              <label>
                Tìm trong trang này
                <input
                  type="search"
                  placeholder="Tên đăng nhập hoặc tên hiển thị"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <label>
                Lọc theo vai trò
                <select
                  value={role}
                  onChange={(event) => {
                    const { value } = event.target;
                    setRole(isRole(value) ? value : "");
                  }}
                >
                  <option value="">Mọi vai trò</option>
                  {roles.map((value) => (
                    <option key={value} value={value}>
                      {roleLabels[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lọc theo trạng thái
                <select
                  value={state}
                  onChange={(event) => {
                    const { value } = event.target;
                    setState(value in statusLabels ? (value as Status) : "");
                  }}
                >
                  <option value="">Mọi trạng thái</option>
                  {Object.entries(statusLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {(search || role || state) && (
                <button
                  type="button"
                  className="plain"
                  onClick={() => {
                    setSearch("");
                    setRole("");
                    setState("");
                  }}
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
            {visible.length === 0 && (
              <p>Không có tài khoản phù hợp trong trang này.</p>
            )}
          </>
        )}
        <ul className="recent" aria-label="Tài khoản">
          {visible.map((account) => (
            <li key={account.id}>
              <div className="stack">
                <strong>{account.displayName}</strong>
                <span className="soft">
                  {account.username} · {statusLabels[statusOf(account)]}
                </span>
                <label>
                  Vai trò của {account.displayName}
                  <select
                    value={account.role}
                    disabled={locked || account.id === session.accountId}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (isRole(next)) setChange({ account, role: next });
                    }}
                  >
                    {roles.map((value) => (
                      <option key={value} value={value}>
                        {roleLabels[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="actions">
                  <button
                    type="button"
                    className="plain"
                    disabled={locked || account.id === session.accountId}
                    onClick={() => {
                      if (account.active) setChange({ account, active: false });
                      else
                        void update(
                          account,
                          { active: true },
                          `Đã mở khóa tài khoản của ${account.displayName}.`,
                        );
                    }}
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
        </div>
      </section>
      {change && (
        <ConfirmDialog
          title={
            "role" in change ? "Đổi vai trò tài khoản?" : "Khóa tài khoản này?"
          }
          confirm={"role" in change ? "Đổi vai trò" : "Khóa tài khoản"}
          busy={busy}
          onConfirm={confirmChange}
          onCancel={() => setChange(undefined)}
        >
          <p>
            <strong>
              {change.account.displayName} ({change.account.username})
            </strong>
          </p>
          {"role" in change ? (
            <p>
              {roleLabels[change.account.role]} → {roleLabels[change.role]}. Mọi
              phiên đăng nhập của người này sẽ kết thúc. Họ phải đăng nhập lại
              để dùng vai trò mới.
            </p>
          ) : (
            <p>
              Mọi phiên đăng nhập của người này sẽ kết thúc và họ không đăng
              nhập được cho tới khi bạn mở khóa. Bài nộp và điểm vẫn được giữ.
            </p>
          )}
        </ConfirmDialog>
      )}
    </main>
  );
}
