import { useEffect, useState, useLayoutEffect, useRef } from "react";

import { errorMessage, listNotifications, readLab, type Lab } from "./api.js";
import { AccountManagementPage } from "./AccountManagementPage.js";
import { AppealDetailPage, AppealsPage } from "./AppealsPage.js";
import { CalendarPage } from "./CalendarPage.js";
import { ClassDetailPage } from "./ClassDetailPage.js";
import { ClassManagementPage } from "./ClassManagementPage.js";
import { ClassLabsPage } from "./ClassLabsPage.js";
import { CreateLabPage, confirmDiscard } from "./CreateLabPage.js";
import { EvaluationReportPage } from "./EvaluationReportPage.js";
import { GradingMetricsPage } from "./GradingMetricsPage.js";
import { HomePage } from "./HomePage.js";
import { GradebookPage } from "./GradebookPage.js";
import { LabTemplatesPage } from "./LabTemplatesPage.js";
import { LabSubmissionsPage } from "./LabSubmissionsPage.js";
import { LoadReportPage } from "./LoadReportPage.js";
import { MetricsPage } from "./MetricsPage.js";
import { MySubmissionsPage } from "./MySubmissionsPage.js";
import { MyGradesPage } from "./MyGradesPage.js";
import { NotificationInboxPage } from "./NotificationInboxPage.js";
import { OperationsPage } from "./OperationsPage.js";
import { RecoveryStatusPage } from "./RecoveryStatusPage.js";
import { ReviewInboxPage } from "./ReviewInboxPage.js";
import { SessionGate } from "./SessionGate.js";
import { ReviewLab } from "./ReviewLab.js";
import {
  canReadOperations,
  rememberLab,
  sessionScope,
  type Session,
} from "./session.js";
import { StudentLab } from "./StudentLab.js";
import { StudentDashboard } from "./StudentDashboard.js";
import { TaDashboard } from "./TaDashboard.js";
import { ErrorText } from "./ui.js";
import { ProfilePage } from "./ProfilePage.js";
import { WorkspaceShell } from "./WorkspaceShell.js";

// Preserve the dashboard fallback for legacy links with undecodable IDs.
function isDashboardFallback(path: string, role: Session["role"]) {
  if (path === "#/new" && role === "student") return true;
  if (!/^#\/(labs|classes)\//.test(path)) return false;
  try {
    decodeURIComponent(path);
    return false;
  } catch {
    return true;
  }
}

function labIdOf(hash: string): string | undefined {
  const encoded = /^#\/labs\/([^/?]+)(?:\?.*)?$/.exec(hash)?.[1];
  try {
    return encoded && decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

function classRoute(hash: string) {
  const match =
    /^#\/classes\/([^/]+)(?:\/(new|labs|templates|gradebook|appeals)|\/drafts\/([^/]+))?$/.exec(
      hash,
    );
  if (!match?.[1]) return undefined;
  try {
    return {
      id: decodeURIComponent(match[1]),
      page: match[2],
      draftId: match[3] ? decodeURIComponent(match[3]) : undefined,
    };
  } catch {
    return undefined;
  }
}

function LabPage({
  id,
  session,
  receipt,
  constraint,
}: {
  id: string;
  session: Session;
  receipt?: string | undefined;
  constraint?: string | undefined;
}) {
  const [lab, setLab] = useState<Lab>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const scope = sessionScope(session);

  useEffect(() => {
    const controller = new AbortController();
    readLab(id, session.token, controller.signal)
      .then((next) => {
        rememberLab(scope, next.id);
        setLab(next);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(reason));
      });
    return () => controller.abort();
  }, [id, session.token, attempt, scope]);

  if (lab)
    return session.role === "ta" ? (
      <ReviewLab
        lab={lab}
        session={session}
        initialSelection={
          receipt
            ? {
                submissionId: receipt,
                ...(constraint ? { constraintId: constraint } : {}),
              }
            : undefined
        }
      />
    ) : (
      <StudentLab lab={lab} session={session} initialReceipt={receipt} />
    );
  return (
    <main className="narrow stack">
      {error ? (
        <>
          <h1>Chưa mở được lab</h1>
          <ErrorText>{error}</ErrorText>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                setError("");
                setAttempt(attempt + 1);
              }}
            >
              Thử lại
            </button>
            <a href="#/">Mở lab khác</a>
          </div>
        </>
      ) : (
        <p role="status">Đang tải lab…</p>
      )}
    </main>
  );
}

function operationsPage(
  path: string | undefined,
  session: Session,
  trace: string | undefined,
) {
  switch (path) {
    case "#/ops":
      return <OperationsPage session={session} />;
    case "#/ops/metrics":
      return <MetricsPage session={session} trace={trace} />;
    case "#/ops/budget":
      return <GradingMetricsPage session={session} />;
    case "#/ops/load-reports":
      return <LoadReportPage session={session} />;
    case "#/ops/eval-reports":
      return <EvaluationReportPage session={session} />;
    case "#/ops/recovery":
      return <RecoveryStatusPage session={session} />;
    default:
      return undefined;
  }
}

export function App() {
  return (
    <SessionGate>
      {(session, signOut) => (
        <Workspace key={session.token} session={session} signOut={signOut} />
      )}
    </SessionGate>
  );
}

function Workspace({
  session,
  signOut,
}: {
  session: Session;
  signOut: () => void;
}) {
  const dirtyRef = useRef(false);
  // Keep rendering the accepted route until hash navigation (including Back) is confirmed.
  const [hash, setHash] = useState(() => location.hash);
  useLayoutEffect(() => {
    let length = history.length;
    function navigate() {
      const addedEntry = history.length > length;
      length = history.length;
      if (location.hash === hash) return;
      if (confirmDiscard(dirtyRef.current)) setHash(location.hash);
      // Undo a new link, or restore the form after Back without overwriting its destination.
      else if (addedEntry) history.back();
      else history.pushState(null, "", hash);
    }
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, [hash]);
  const [unreadCount, setUnreadCount] = useState(0);
  const inInbox = hash === "#/notifications";
  useEffect(() => {
    if (canReadOperations(session) || inInbox) return;
    const controller = new AbortController();
    void listNotifications(
      session.token,
      true,
      undefined,
      controller.signal,
    ).then(
      (page) => {
        if (!controller.signal.aborted) setUnreadCount(page.unreadCount);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [session, inInbox]);
  const id = labIdOf(hash);
  const historyLab = /^#\/labs\/([a-zA-Z0-9_-]+)\/history$/.exec(hash)?.[1];
  const staffLab = /^#\/labs\/([a-zA-Z0-9_-]+)\/(submissions|budget)$/.exec(
    hash,
  );
  const appeal = /^#\/appeals\/([a-zA-Z0-9_-]+)$/.exec(hash)?.[1];
  const query = new URLSearchParams(hash.split("?")[1]);
  const receipt = query.get("submission") ?? undefined;
  const constraint = query.get("constraint") ?? undefined;
  const path = hash.split("?")[0];
  const route = classRoute(hash);
  const operations = operationsPage(
    path,
    session,
    query.get("trace") ?? undefined,
  );
  return (
    <WorkspaceShell
      session={session}
      hash={hash}
      classId={route?.id}
      labId={id ?? historyLab ?? staffLab?.[1]}
      signOut={() => {
        if (confirmDiscard(dirtyRef.current)) signOut();
      }}
      unreadCount={unreadCount}
    >
      {session.role === "viewer" ? (
        (operations ?? <MetricsPage session={session} />)
      ) : hash === "#/profile" ? (
        <ProfilePage session={session} />
      ) : historyLab && session.role === "student" ? (
        <MySubmissionsPage
          key={historyLab}
          session={session}
          labId={historyLab}
        />
      ) : staffLab?.[1] && session.role === "ta" ? (
        staffLab[2] === "budget" ? (
          <GradingMetricsPage
            key={staffLab[1]}
            session={session}
            labId={staffLab[1]}
          />
        ) : (
          <LabSubmissionsPage
            key={staffLab[1]}
            session={session}
            labId={staffLab[1]}
          />
        )
      ) : id ? (
        <LabPage
          key={`${sessionScope(session)} ${id} ${receipt ?? ""} ${constraint ?? ""}`}
          id={id}
          session={session}
          receipt={receipt}
          constraint={constraint}
        />
      ) : (route?.page === "new" || route?.draftId || hash === "#/new") &&
        session.role === "ta" ? (
        <CreateLabPage
          key={hash}
          dirtyRef={dirtyRef}
          session={session}
          initialClassId={route?.id}
          draftId={route?.draftId}
        />
      ) : route?.page === "labs" ? (
        <ClassLabsPage key={route.id} classId={route.id} session={session} />
      ) : route?.page === "templates" && session.role === "ta" ? (
        <LabTemplatesPage key={route.id} classId={route.id} session={session} />
      ) : route?.page === "gradebook" && session.role === "ta" ? (
        <GradebookPage key={route.id} classId={route.id} session={session} />
      ) : route?.page === "appeals" && session.role === "ta" ? (
        <AppealsPage key={route.id} classId={route.id} session={session} />
      ) : route ? (
        <ClassDetailPage key={route.id} id={route.id} session={session} />
      ) : hash === "#/admin/classes" && session.role === "admin" ? (
        <ClassManagementPage session={session} />
      ) : hash === "#/admin/accounts" && session.role === "admin" ? (
        <AccountManagementPage session={session} />
      ) : hash === "#/me/submissions" && session.role === "student" ? (
        <MySubmissionsPage session={session} />
      ) : hash === "#/me/grades" && session.role === "student" ? (
        <MyGradesPage session={session} />
      ) : appeal && session.role !== "admin" ? (
        <AppealDetailPage key={appeal} id={appeal} session={session} />
      ) : hash === "#/appeals" && session.role !== "admin" ? (
        <AppealsPage session={session} />
      ) : hash === "#/calendar" && session.role !== "admin" ? (
        <CalendarPage session={session} />
      ) : hash === "#/notifications" && session.role !== "admin" ? (
        <NotificationInboxPage
          session={session}
          onUnreadCountChange={setUnreadCount}
        />
      ) : path === "#/review-tasks" && session.role === "ta" ? (
        <ReviewInboxPage session={session} />
      ) : operations ? (
        operations
      ) : path && path !== "#/" && !isDashboardFallback(path, session.role) ? (
        <main className="narrow stack">
          <h1>404 · Không tìm thấy trang</h1>
          <p>Đường dẫn này không tồn tại hoặc bạn không có quyền truy cập.</p>
          <a href="#/">
            Về {session.role === "admin" ? "trang quản trị" : "lớp của tôi"}
          </a>
        </main>
      ) : session.role === "student" ? (
        <StudentDashboard session={session} />
      ) : session.role === "ta" ? (
        <TaDashboard session={session} />
      ) : (
        <HomePage session={session} />
      )}
    </WorkspaceShell>
  );
}
