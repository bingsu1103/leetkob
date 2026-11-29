import { createHmac, timingSafeEqual } from "node:crypto";

export const MIN_SECRET_LENGTH = 32;

function sign(identity: string, secret: string): string {
  return createHmac("sha256", secret).update(identity).digest("base64url");
}

export function createAccessCode(identity: string, secret: string): string {
  return `${identity}.${sign(identity, secret)}`;
}

// Returns the proven identity as a bearer header, or undefined for a forgery.
export function verifyAccessCode(
  authorization: string | undefined,
  secret: string,
): string | undefined {
  const code = /^Bearer (.+)\.([A-Za-z0-9_-]{43})$/.exec(authorization ?? "");
  const [, identity, signature] = code ?? [];
  if (identity === undefined || signature === undefined) return undefined;
  const expected = Buffer.from(sign(identity, secret));
  return timingSafeEqual(Buffer.from(signature), expected)
    ? `Bearer ${identity}`
    : undefined;
}
