import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ClassSummary } from "./api.js";
import { roleLabels, type Session } from "./session.js";
import { SubmissionHeatmap } from "./SubmissionHeatmap.js";
import { Title } from "./ui.js";

export const ProfileClasses = createContext<ClassSummary[] | undefined>(
  undefined,
);

export function AccountMenu({
  session,
  signOut,
  active,
}: {
  session: Session;
  signOut: () => void;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function closeOutside(e: Event) {
      if (e.target instanceof Node && !container.current?.contains(e.target))
        setOpen(false);
    }
    function close() {
      setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    window.addEventListener("hashchange", close);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      window.removeEventListener("hashchange", close);
    };
  }, [open]);
  if (session.role === "viewer")
    return (
      <>
        <span>{session.label}</span>
        <button className="plain" onClick={signOut}>
          Đăng xuất
        </button>
      </>
    );
  return (
    <>
      <div
        className="account-menu"
        ref={container}
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            setOpen(false);
            trigger.current?.focus();
          }
        }}
      >
        <button
          ref={trigger}
          aria-expanded={open}
          aria-controls="account-links"
          onClick={() => setOpen(!open)}
        >
          <span>{session.label}</span> <span aria-hidden="true">⌄</span>
        </button>
        <div id="account-links" hidden={!open}>
          <a
            href="#/profile"
            aria-current={active ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            Hồ sơ của tôi
          </a>
          {open && (
            <button
              className="plain"
              onClick={() => {
                setOpen(false);
                signOut();
              }}
            >
              Đăng xuất
            </button>
          )}
        </div>
      </div>
      {!open && (
        <button className="plain" onClick={signOut}>
          Đăng xuất
        </button>
      )}
    </>
  );
}

export function ProfilePage({ session }: { session: Session }) {
  const classes = useContext(ProfileClasses);
  const role = roleLabels[session.role];
  const name = session.label.startsWith(role + " ")
    ? session.label.slice(role.length + 1)
    : session.label;
  return (
    <main className="profile-page">
      <Title>Hồ sơ của tôi</Title>
      <div className="profile-identity">
        <strong>{name}</strong>
        <span>{role}</span>
      </div>
      {session.role === "student" && (
        <SubmissionHeatmap token={session.token} />
      )}
      {session.role !== "admin" && (
        <section>
          <h2>Lớp của tôi</h2>
          {!classes ? (
            <p>Xem trạng thái tải lớp ở đầu trang.</p>
          ) : classes.length === 0 ? (
            <p>
              Bạn chưa có lớp. Hãy liên hệ quản trị viên để được thêm vào lớp.
            </p>
          ) : (
            <ul className="recent">
              {classes.map((item) => (
                <li key={item.id}>
                  <a href={"#/classes/" + encodeURIComponent(item.id)}>
                    {item.name}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
