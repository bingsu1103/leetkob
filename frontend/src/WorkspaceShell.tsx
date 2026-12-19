import { useEffect, useState, type ReactNode } from "react";

import { listClasses, type ClassSummary } from "./api.js";
import type { Session } from "./session.js";

export function WorkspaceShell({
  session,
  hash,
  classId,
  signOut,
  unreadCount = 0,
  children,
}: {
  session: Session;
  hash: string;
  classId?: string | undefined;
  signOut: () => void;
  unreadCount?: number;
  children: ReactNode;
}) {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const viewer = session.role === "viewer";
  useEffect(() => {
    if (viewer) return;
    const controller = new AbortController();
    async function loadClasses() {
      const classes: ClassSummary[] = [];
      let cursor: string | null = null;
      do {
        const page = await listClasses(
          session.token,
          undefined,
          controller.signal,
          cursor,
        );
        if (controller.signal.aborted) return;
        classes.push(...page.items);
        setClasses([...classes]);
        cursor = page.nextCursor;
      } while (cursor);
    }
    void loadClasses().catch(() => undefined);
    return () => controller.abort();
  }, [session.token, session.accountId, viewer]);

  const nav = viewer
    ? [
        { label: "Bảng số liệu", path: "#/ops/metrics" },
        { label: "Vận hành", path: "#/ops" },
      ]
    : session.role === "admin"
      ? [
          { label: "Tổng quan", path: "#/" },
          { label: "Lớp học", path: "#/admin/classes" },
          { label: "Tài khoản", path: "#/admin/accounts" },
          { label: "Vận hành", path: "#/ops" },
        ]
      : [
          { label: "Lớp của tôi", path: "#/" },
          ...(session.role === "ta"
            ? [
                { label: "Tạo lab", path: "#/new" },
                { label: "Cần duyệt", path: "#/review-tasks" },
              ]
            : [
                { label: "Bài nộp của tôi", path: "#/me/submissions" },
                { label: "Điểm của tôi", path: "#/me/grades" },
              ]),
          { label: "Khiếu nại", path: "#/appeals" },
          { label: "Lịch", path: "#/calendar" },
          { label: "Thông báo", path: "#/notifications" },
        ];
  const selectedClass = classes.find((item) => item.id === classId);

  return (
    <div className="workspace">
      <a
        className="skip-link"
        href="#workspace-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("workspace-content")?.focus();
        }}
      >
        Đến nội dung
      </a>
      <aside className="workspace-sidebar">
        <a className="logo" href="#/">
          LeeTKOB
        </a>
        <nav aria-label="Điều hướng workspace">
          {nav.map((item) => (
            <a
              key={item.path}
              href={item.path}
              aria-current={(hash || "#/") === item.path ? "page" : undefined}
            >
              {item.label}
              {item.path === "#/notifications" && unreadCount > 0 && (
                <span
                  className="notification-count"
                  aria-label={`${unreadCount} chưa đọc`}
                >
                  {unreadCount}
                </span>
              )}
            </a>
          ))}
        </nav>
      </aside>
      <div className="workspace-content" id="workspace-content" tabIndex={-1}>
        <header className="workspace-header">
          <div className="workspace-context">
            {viewer ? <span>Chỉ xem vận hành</span> : <a href="#/">Lớp học</a>}
            {selectedClass && (
              <>
                <span aria-hidden="true">/</span>
                <span>{selectedClass.name}</span>
              </>
            )}
            {classes.length > 0 && (
              <label className="class-picker">
                <span className="visually-hidden">Chuyển lớp</span>
                <select
                  value={selectedClass?.id ?? ""}
                  onChange={(event) => {
                    const id = event.target.value;
                    location.hash = id
                      ? `#/classes/${encodeURIComponent(id)}`
                      : "#/";
                  }}
                >
                  <option value="">Chọn lớp</option>
                  {classes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="workspace-account">
            <span className="soft">{session.label}</span>
            <button className="plain" onClick={signOut}>
              Đăng xuất
            </button>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
