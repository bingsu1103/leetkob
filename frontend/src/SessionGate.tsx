import { useEffect, useState, type ReactNode } from "react";

import { ApiError, endSession, errorMessage, readSession } from "./api.js";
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
  const [session, setSession] = useState<Session>();
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    const legacy = loadSession();
    if (legacy) {
      saveSession(legacy);
      setSession(legacy);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void readSession(controller.signal).then(
      (profile) => {
        if (controller.signal.aborted) return;
        const restored = profileSession(profile);
        saveSession(restored);
        setSession(restored);
        setLoading(false);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401)
          saveSession(undefined);
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!session) return;
    function expire() {
      setExpired(true);
      saveSession(undefined);
      setSession(undefined);
      setSignOutError("");
    }
    addEventListener("leetkob:session-expired", expire);
    return () => removeEventListener("leetkob:session-expired", expire);
  }, [session]);

  useEffect(() => {
    if (!session?.accountId) return;
    const { token } = session;
    const controller = new AbortController();
    function revalidate() {
      if (document.visibilityState === "hidden") return;
      void readSession(controller.signal, token)
        .then((profile) => {
          if (
            !controller.signal.aborted &&
            (profile.id !== session?.accountId ||
              profile.expiresAt !== session.expiresAt)
          )
            window.dispatchEvent(new Event("leetkob:session-expired"));
        })
        .catch((failure: unknown) => {
          if (
            !controller.signal.aborted &&
            failure instanceof ApiError &&
            failure.status === 401
          )
            window.dispatchEvent(new Event("leetkob:session-expired"));
        });
    }
    window.addEventListener("focus", revalidate);
    const timer = setInterval(revalidate, 60_000);
    return () => {
      controller.abort();
      window.removeEventListener("focus", revalidate);
      clearInterval(timer);
    };
  }, [session]);

  function change(next: Session | undefined) {
    setExpired(false);
    setSignOutError("");
    saveSession(next);
    setSession(next);
  }

  async function signOut() {
    if (!session) return;
    setSignOutError("");
    try {
      if (session.accountId) await endSession(session.token);
      location.hash = "#/";
      change(undefined);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) change(undefined);
      else setSignOutError(errorMessage(error));
    }
  }

  if (loading)
    return (
      <main className="narrow">
        <p role="status">Đang kiểm tra phiên…</p>
      </main>
    );
  if (!session) return <LoginPage expired={expired} onSignIn={change} />;
  return (
    <>
      {signOutError && <ErrorText>{signOutError}</ErrorText>}
      {children(session, () => {
        void signOut();
      })}
    </>
  );
}
