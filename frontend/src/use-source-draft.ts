import { useEffect, useRef, useState } from "react";
import { openDraft, type Session } from "./session.js";

// The workspace remounts the editor for each account and lab.
export function useSourceDraft(session: Session, lab: string) {
  const [draft] = useState(() => openDraft(session, lab));
  const [source, setSource] = useState(draft.initial?.source ?? "");
  const [savedAt, setSavedAt] = useState(draft.initial?.savedAt);
  const pending = useRef<(() => void) | undefined>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    function flush() {
      pending.current?.();
    }
    window.addEventListener("pagehide", flush);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const timer = useRef<number | undefined>(undefined);
  function edit(value: string) {
    // A file read can finish after navigating to another editor.
    if (!mounted.current) return;
    setSource(value);
    window.clearTimeout(timer.current);
    function flush() {
      window.clearTimeout(timer.current);
      pending.current = undefined;
      setSavedAt(draft.save(value));
    }
    pending.current = flush;
    if (value) timer.current = window.setTimeout(flush, 1000);
    else flush();
  }
  return { source, edit, savedAt };
}
