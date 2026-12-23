import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import type { Session } from "./session.js";

export function Underlined({ children }: { children: string }) {
  return (
    <em className="underlined">
      {children}
      <svg viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true">
        <path d="M2 9C80 1 190 2 298 6" />
      </svg>
    </em>
  );
}

// Sets the last word of a title in the italic face.
export function Title({ children }: { children: string }) {
  const words = children.trim().split(/\s+/);
  const last = words.pop() ?? "";
  useEffect(() => {
    document.title = `${children} - LeeTKOB`;
  }, [children]);
  return (
    <h1>
      {words.join(" ")} <Underlined>{last}</Underlined>
    </h1>
  );
}

export function TopBar({
  session,
  onSignOut,
}: {
  session: Session;
  onSignOut: () => void;
}) {
  return (
    <header className="top">
      <a className="logo" href="#/">
        LeeTKOB
      </a>
      <nav aria-label="Chính">
        <a href="#/">Mở lab</a>
        {session.role === "ta" && <a href="#/new">Tạo lab</a>}
        {session.role === "admin" && <a href="#/admin/accounts">Tài khoản</a>}
      </nav>
      <span className="soft">{session.label}</span>
      <button className="plain" onClick={onSignOut}>
        Đăng xuất
      </button>
    </header>
  );
}

const TOKENS =
  /(\/\/.*|"(?:\\.|[^"\\])*"|#\w+|\b(?:auto|bool|break|case|char|class|const|constexpr|continue|do|double|else|false|float|for|if|int|long|namespace|return|short|signed|sizeof|static|struct|switch|template|true|typename|unsigned|using|void|while)\b)/;

export function CodeText({ children }: { children: string }) {
  return (
    <code>
      {children.split(TOKENS).map((part, index) =>
        index % 2 === 0 || part.startsWith('"') ? (
          part
        ) : (
          <span key={index} className={part.startsWith("//") ? "soft" : "kw"}>
            {part}
          </span>
        ),
      )}
    </code>
  );
}

export function CodeLine({
  number,
  marked = false,
  children,
}: {
  number: ReactNode;
  marked?: boolean;
  children: string;
}) {
  return (
    <div className={marked ? "line marked" : "line"}>
      <span className="number">{number}</span>
      <CodeText>{children}</CodeText>
    </div>
  );
}

export function formatTime(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function percentOf(value: number, total: number) {
  return `${total === 0 ? 0 : Math.round((value / total) * 100)}%`;
}

export function ProgressBar({
  label,
  value,
  total,
}: {
  label: string;
  value: number;
  total: number;
}) {
  return (
    <div className="progress-bar">
      <span>{label}</span>{" "}
      <strong>
        {value}/{total} ({percentOf(value, total)})
      </strong>
      <progress aria-label={label} max={total || 1} value={value} />
    </div>
  );
}

// For deadlines and audit times that must not be misread.
export function formatExactTime(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
}

export function ConfirmDialog({
  title,
  confirm,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  confirm: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Closing before removal returns the focus to the control that opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2>{title}</h2>
      {children}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "Đang lưu…" : confirm}
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          Hủy
        </button>
      </div>
    </dialog>
  );
}

export function points(value: number) {
  return value.toLocaleString("vi-VN");
}

export function ErrorText({ children }: { children: string }) {
  return (
    <p role="alert" className="error">
      {children}
    </p>
  );
}
