import { useEffect, useState, useSyncExternalStore } from "react";

import { errorMessage, readLab, type Lab } from "./api.js";
import { AccountManagementPage } from "./AccountManagementPage.js";
import { CreateLabPage } from "./CreateLabPage.js";
import { HomePage } from "./HomePage.js";
import { SessionGate } from "./SessionGate.js";
import { ReviewLab } from "./ReviewLab.js";
import { rememberLab, sessionScope, type Session } from "./session.js";
import { StudentLab } from "./StudentLab.js";
import { ErrorText, TopBar } from "./ui.js";

// Hash routes keep page paths apart from the API paths on the same origin.
function subscribe(listener: () => void) {
  addEventListener("hashchange", listener);
  return () => removeEventListener("hashchange", listener);
}

function labIdOf(hash: string): string | undefined {
  const encoded = /^#\/labs\/([^/]+)$/.exec(hash)?.[1];
  try {
    return encoded && decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

function LabPage({ id, session }: { id: string; session: Session }) {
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
      <ReviewLab lab={lab} session={session} />
    ) : (
      <StudentLab lab={lab} session={session} />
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

export function App() {
  return (
    <SessionGate>
      {(session, signOut) => <Workspace session={session} signOut={signOut} />}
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
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const id = labIdOf(hash);
  return (
    <>
      <TopBar session={session} onSignOut={signOut} />
      {id ? (
        <LabPage
          key={`${sessionScope(session)} ${id}`}
          id={id}
          session={session}
        />
      ) : hash === "#/new" && session.role === "ta" ? (
        <CreateLabPage session={session} />
      ) : hash === "#/admin/accounts" && session.role === "admin" ? (
        <AccountManagementPage session={session} />
      ) : (
        <HomePage session={session} />
      )}
    </>
  );
}
