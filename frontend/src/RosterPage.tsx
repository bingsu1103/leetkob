import { useState, type FormEvent } from "react";

import {
  commitRoster,
  errorMessage,
  previewRoster,
  type RosterPreview,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText } from "./ui.js";

const labels = {
  ready: "Sẵn sàng",
  duplicate: "Trùng",
  "unknown-account": "Không tìm thấy tài khoản sinh viên",
  invalid: "Tên đăng nhập không hợp lệ",
};

export function RosterPage({
  session,
  classId,
  updated,
}: {
  session: Session;
  classId: string;
  updated: () => void;
}) {
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<RosterPreview>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);

  function change(value: string) {
    setCsv(value);
    setPreview(undefined);
    setStatus("");
  }

  async function perform(operation: () => Promise<void>) {
    setPending(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      setPreview(await previewRoster(session.token, classId, csv));
      setStatus("");
    });
  }

  function commit() {
    if (!preview || preview.rows.some((row) => row.blocking)) return;
    void perform(async () => {
      const result = await commitRoster(
        session.token,
        classId,
        preview.previewId,
      );
      setStatus(
        `Đã thêm ${result.inserted} sinh viên. Bỏ qua ${result.skipped} dòng.`,
      );
      setPreview(undefined);
      updated();
    });
  }

  return (
    <section className="stack">
      <h2>Nhập danh sách sinh viên</h2>
      <form className="stack" onSubmit={check}>
        <label htmlFor="roster-file">Tệp CSV</label>
        <input
          id="roster-file"
          type="file"
          accept=".csv,text/csv"
          disabled={pending}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            void perform(async () => {
              if (file.size > 100_000) throw new Error("Tệp CSV quá lớn.");
              change(await file.text());
            });
          }}
        />
        <label htmlFor="roster-csv">CSV có cột username</label>
        <textarea
          id="roster-csv"
          rows={4}
          value={csv}
          disabled={pending}
          onChange={(event) => change(event.target.value)}
          required
        />
        <div className="actions">
          <button className="primary" disabled={pending}>
            Xem trước
          </button>
        </div>
      </form>
      {error && <ErrorText>{error}</ErrorText>}
      {status && <p role="status">{status}</p>}
      {preview && (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Dòng</th>
                <th>Tên đăng nhập</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((row) => (
                <tr key={row.line}>
                  <td>{row.line}</td>
                  <td>{row.username}</td>
                  <td>{labels[row.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="actions">
            <button
              className="primary"
              disabled={pending || preview.rows.some((row) => row.blocking)}
              onClick={commit}
            >
              Xác nhận thêm
            </button>
          </div>
        </>
      )}
    </section>
  );
}
