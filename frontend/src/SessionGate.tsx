import { useEffect, useState, type ReactNode } from "react";

import { endSession, errorMessage, readSession } from "./api.js";
import { LoginPage } from "./LoginPage.js";
import {
  loadSession,
  profileSession,
  saveSession,
  type Session,
} from "./session.js";
import { ErrorText } from "./ui.js";

export function SessionGate({
  children,
}: {
  children: (session: Session, signOut: () => void) => ReactNode;
}) {
  const [session, setSession] = useState(loadSession);
  const [loading, setLoading] = useState(() => loadSession() === undefined);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    if (loadSession()) return;
    const controller = new AbortController();
    void readSession(controller.signal).then(
      (profile) => {
        if (controller.signal.aborted) return;
        setSession(profileSession(profile));
        setLoading(false);
      },
      () => {
        if (!controller.signal.aborted) setLoading(false);
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    function expire() {
      saveSession(undefined);
      setSession(undefined);
    }
    addEventListener("leetkob:session-expired", expire);
    return () => removeEventListener("leetkob:session-expired", expire);
  }, []);

  function change(next: Session | undefined) {
    saveSession(next);
    setSession(next);
  }

  async function signOut() {
    if (!session) return;
    setSignOutError("");
    try {
      if (!session.token) await endSession();
      location.hash = "#/";
      change(undefined);
    } catch (error) {
      setSignOutError(errorMessage(error));
    }
  }

  if (loading)
    return (
      <main className="narrow">
        <p role="status">Đang kiểm tra phiên…</p>
      </main>
    );
  if (!session) return <LoginPage onSignIn={change} />;
  return (
    <>
      {signOutError && <ErrorText>{signOutError}</ErrorText>}
      {children(session, () => {
        void signOut();
      })}
    </>
  );
}
