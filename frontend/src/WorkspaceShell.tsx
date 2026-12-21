import { useEffect, useState, type ReactNode } from "react";

import { AccountMenu, ProfileClasses } from "./ProfilePage.js";
import { listLabs, listClasses, type ClassSummary } from "./api.js";
import type { Session } from "./session.js";

function currentSection(hash: string, role: Session["role"]) {
  const path = hash.split("?")[0] || "#/";
  if (role === "viewer" && (path === "#/" || path === "#/ops/metrics"))
    return "#/ops/metrics";
  if (path.startsWith("#/ops/")) return "#/ops";
  if (path.startsWith("#/appeals/") || path.endsWith("/appeals"))
    return "#/appeals";
  if (path.startsWith("#/classes/")) {
    if (role === "admin") return "#/admin/classes";
    if (role === "ta" && (path.endsWith("/new") || path.includes("/drafts/")))
      return "#/new";
    return "#/";
  }
  if (path.startsWith("#/labs/"))
    return path.endsWith("/history") ? "#/me/submissions" : "#/";
  return path;
}

function useLabClass(token: string, labId: string | undefined) {
  const [match, setMatch] = useState<{ lab: string; id: string }>();
  useEffect(() => {
    if (!labId) return;
    const controller = new AbortController();
    async function findClass(lab: string) {
      let cursor: string | null = null;
      do {
        const page = await listLabs(
          token,
          null,
          cursor ? { cursor } : {},
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const found = page.items.find(
          (item) => item.id === lab && item.status !== "draft",
        );
        if (found) {
          setMatch({ lab, id: found.classId });
          return;
        }
        cursor = page.nextCursor;
      } while (cursor);
    }
    // Class context is optional. A failed lookup must not block opening the lab.
    void findClass(labId).catch(() => undefined);
    return () => controller.abort();
  }, [labId, token]);
  return match && match.lab === labId ? match.id : undefined;
}

export function WorkspaceShell({
  session,
  hash,
  classId,
  labId,
  signOut,
  unreadCount = 0,
  children,
}: {
  session: Session;
  hash: string;
  labId?: string | undefined;
  classId?: string | undefined;
  signOut: () => void;
  unreadCount?: number;
  children: ReactNode;
}) {
  const viewer = session.role === "viewer";
  const [loaded, setClasses] = useState<ClassSummary[]>();
  const classes = loaded ?? [];
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const parentId = useLabClass(session.token, viewer ? undefined : labId);
  const active = currentSection(hash, session.role);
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

        cursor = page.nextCursor;
      } while (cursor);
      setClasses(classes);
    }
    void loadClasses().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [session.token, session.accountId, viewer, retry]);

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
  const selectedClass = classes.find(
    (item) => item.id === (classId ?? parentId),
  );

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
              aria-current={active === item.path ? "page" : undefined}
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
                {labId ? (
                  <a href={"#/classes/" + encodeURIComponent(selectedClass.id)}>
                    Về lớp {selectedClass.name}
                  </a>
                ) : (
                  <span>{selectedClass.name}</span>
                )}
              </>
            )}
            {viewer ? null : failed ? (
              <span>
                Không tải được lớp.{" "}
                <button
                  onClick={() => {
                    setFailed(false);
                    setRetry(retry + 1);
                  }}
                >
                  Thử lại tải lớp
                </button>
              </span>
            ) : !loaded ? (
              <span>Đang tải danh sách lớp…</span>
            ) : !classes.length && session.role !== "admin" ? (
              <span>Chưa có lớp</span>
            ) : null}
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
            <AccountMenu
              session={session}
              signOut={signOut}
              active={hash === "#/profile"}
            />
          </div>
        </header>
        <ProfileClasses.Provider value={loaded}>
          {children}
        </ProfileClasses.Provider>
      </div>
    </div>
  );
}
