const TOKEN_KEY = "leetkob:token";
const LIMIT = 10;

export const roleLabels = {
  ta: "Trợ giảng",
  student: "Sinh viên",
  admin: "Quản trị",
  viewer: "Chỉ xem",
};

export interface Session {
  token: string;
  role: keyof typeof roleLabels;
  label: string;
  accountId?: string;
  expiresAt?: string;
}

export function profileSession(profile: SessionProfile): Session {
  return {
    token: `account:${profile.id}`,
    accountId: profile.id,
    expiresAt: profile.expiresAt,
    role: profile.role,
    label: `${roleLabels[profile.role]} ${profile.displayName}`,
  };
}

export const canReadOperations = ({ role }: Session) =>
  role === "admin" || role === "viewer";

export function sessionScope(session: Session): string {
  return session.accountId ? `account:${session.accountId}` : session.token;
}

export function parseToken(value: string): Session | undefined {
  const token = value.trim();
  const match = /^(ta|student|admin|viewer):([!-~]+)$/.exec(token);
  if (!match) return undefined;
  const role = match[1] as Session["role"];
  // A signed access code ends with the signature.
  const name = (match[2] ?? "").replace(/\.[\w-]{43}$/, "");
  return { token, role, label: `${roleLabels[role]} ${name}` };
}

// Storage can be blocked, and the app must work without it.
function attempt<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch {
    return undefined;
  }
}

// Per tab, so a TA tab and a student tab can stay signed in side by side.
export function loadSession() {
  return parseToken(attempt(() => sessionStorage.getItem(TOKEN_KEY)) ?? "");
}

export function saveSession(session: Session | undefined) {
  clearPreviousWork(session);
  attempt(() =>
    session?.token && !session.accountId
      ? sessionStorage.setItem(TOKEN_KEY, session.token)
      : sessionStorage.removeItem(TOKEN_KEY),
  );
}

// The API has no listings, so this browser remembers what the account opened.
function remembered(key: string): string[] {
  const value = attempt((): unknown =>
    JSON.parse(localStorage.getItem(key) ?? "[]"),
  );
  return Array.isArray(value)
    ? value.filter((entry) => typeof entry === "string")
    : [];
}

function remember(key: string, id: string): string[] {
  const next = [id, ...remembered(key).filter((entry) => entry !== id)].slice(
    0,
    LIMIT,
  );
  attempt(() => localStorage.setItem(key, JSON.stringify(next)));
  return next;
}

// FNV-1a, so a history key does not leave the access code behind.
function scope(token: string) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < token.length; at += 1)
    hash = Math.imul(hash ^ token.charCodeAt(at), 0x01000193);
  return (hash >>> 0).toString(16);
}

const labsKey = (token: string) => `leetkob:labs:${scope(token)}`;
const attemptsKey = (token: string, lab: string) =>
  `leetkob:attempts:${scope(token)}:${lab}`;

export const recentLabs = (token: string) => remembered(labsKey(token));
export const rememberLab = (token: string, lab: string) =>
  remember(labsKey(token), lab);
export const attempts = (token: string, lab: string) =>
  remembered(attemptsKey(token, lab));
export const rememberAttempt = (token: string, lab: string, id: string) =>
  remember(attemptsKey(token, lab), id);

// A submission whose outcome is unknown keeps its key across reloads, so a
// retry of the same source replays the receipt instead of submitting twice.
const unresolved = new Map<string, Record<string, string>>();
const KEYS_PREFIX = "leetkob:keys:";

const DRAFT_PREFIX = "leetkob:draft:";
let revision = 0;

function workOwner(session: Session | string) {
  if (typeof session === "string") return scope(session);
  return session.accountId
    ? JSON.stringify([session.accountId, session.expiresAt])
    : scope(session.token);
}
function draftPrefix(session: Session) {
  return DRAFT_PREFIX + workOwner(session) + ":";
}

// Pending retries and drafts hold source and must not outlive the sign-in.
function clearPreviousWork(session: Session | undefined) {
  revision++;
  const drafts = session && draftPrefix(session);
  const keys = session && keysName(session, "");
  const obsolete = (name: string) =>
    (name.startsWith(KEYS_PREFIX) && (!keys || !name.startsWith(keys))) ||
    (name.startsWith(DRAFT_PREFIX) && (!drafts || !name.startsWith(drafts)));
  for (const name of unresolved.keys()) {
    if (obsolete(name)) {
      unresolved.delete(name);
      attempt(() => sessionStorage.removeItem(name));
    }
  }
  attempt(() => {
    for (const name of Object.keys(sessionStorage))
      if (obsolete(name)) sessionStorage.removeItem(name);
  });
}

export function openDraft(session: Session, lab: string) {
  const name = draftPrefix(session) + lab;
  // Logout can run before React flushes the editor's unmount cleanup.
  const opened = revision;
  const initial = attempt(() => {
    const raw = sessionStorage.getItem(name);
    if (raw === null) return { source: "", savedAt: "" };
    const data: unknown = JSON.parse(raw);
    if (
      data &&
      typeof data === "object" &&
      "source" in data &&
      typeof data.source === "string" &&
      "savedAt" in data &&
      typeof data.savedAt === "string" &&
      Number.isFinite(Date.parse(data.savedAt))
    )
      return { source: data.source, savedAt: data.savedAt };
    return undefined;
  });
  return {
    initial,
    save(source: string) {
      if (opened !== revision) return;
      const result = attempt(() => {
        const savedAt = source ? new Date().toISOString() : "";
        if (source)
          sessionStorage.setItem(name, JSON.stringify({ source, savedAt }));
        else sessionStorage.removeItem(name);
        return savedAt;
      });
      if (result === undefined) attempt(() => sessionStorage.removeItem(name));
      return result;
    },
  };
}

const keysName = (session: Session | string, lab: string) =>
  `${KEYS_PREFIX}${workOwner(session)}:${lab}`;

function readKeys(name: string): Record<string, string> {
  const current = unresolved.get(name);
  if (current) return current;
  const stored = attempt((): unknown =>
    JSON.parse(sessionStorage.getItem(name) ?? "null"),
  );
  return typeof stored === "object" && stored !== null
    ? (stored as Record<string, string>)
    : {};
}

function writeKeys(name: string, keys: Record<string, string>) {
  unresolved.set(name, keys);
  attempt(() => sessionStorage.setItem(name, JSON.stringify(keys)));
}

export function submissionKey(
  session: Session | string,
  lab: string,
  source: string,
) {
  const name = keysName(session, lab);
  const keys = readKeys(name);
  const key =
    keys[source] ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  writeKeys(name, { ...keys, [source]: key });
  return key;
}

export function resolveSubmission(
  session: Session | string,
  lab: string,
  source: string,
) {
  const name = keysName(session, lab);
  writeKeys(
    name,
    Object.fromEntries(
      Object.entries(readKeys(name)).filter(([entry]) => entry !== source),
    ),
  );
}
import type { SessionProfile } from "./api.js";
