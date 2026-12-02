import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

import type { IdentityCrypto } from "../application/identity.port.js";

const fixedSalt = Buffer.alloc(16);
const fixedHash = Buffer.alloc(64);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, scryptOptions, (error, hash) => {
      if (error) reject(error);
      else resolve(hash);
    });
  });
}

export const nodeIdentityCrypto: IdentityCrypto = {
  issue: () => randomBytes(32).toString("base64url"),
  digest: (value) => createHash("sha256").update(value).digest("base64url"),
  async hashPassword(value) {
    const salt = randomBytes(16);
    const hash = await derive(value, salt);
    return salt.toString("hex") + ":" + hash.toString("hex");
  },
  async verifyPassword(value, stored) {
    const [salt, hash] = stored?.split(":", 2) ?? [];
    const valid =
      salt &&
      hash &&
      /^[0-9a-f]{32}$/.test(salt) &&
      /^[0-9a-f]{128}$/.test(hash);
    const derived = await derive(
      value,
      valid ? Buffer.from(salt, "hex") : fixedSalt,
    );
    const expected = valid ? Buffer.from(hash, "hex") : fixedHash;
    const equal = timingSafeEqual(derived, expected);
    return Boolean(valid && equal);
  },
};
