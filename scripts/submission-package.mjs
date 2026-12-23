// Checks for the PA5 archive. The command is scripts/package-submission.mjs.
const STUDENT_IDS = "23120205-23120207-23120231";

export function archiveName(total) {
  const value = String(total).trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) > 100)
    throw new Error(`The total must be a number from 0 to 100, not "${total}"`);
  return `${STUDENT_IDS}_${value}.zip`;
}

export function claimedTotal(markdown) {
  const match =
    /^\|\s*\**Total\**\s*\|(?:[^|\n]*\|)*?\s*\**\s*(\d+(?:\.\d+)?)\s*\/\s*100/im.exec(
      markdown,
    );
  return match?.[1] ?? null;
}

const FORBIDDEN = [
  /^\.env(\..+)?$/,
  /^marking\.env$/,
  /^ACCESS\.md$/,
  /\.(pem|key|p12|pfx)$/,
  /^id_(rsa|ed25519|ecdsa)$/,
];

export function forbiddenPaths(paths) {
  return paths.filter((path) => {
    const name = path.split("/").pop() ?? path;
    return name !== ".env.example" && FORBIDDEN.some((rule) => rule.test(name));
  });
}

const SECRETS = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["provider API key", /\bsk-[A-Za-z0-9_-]{20,}/],
  // A value, not "...", a variable or an empty assignment.
  [
    "configured secret",
    /^\s*(?:export\s+)?[A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN)[A-Z0-9_]*=(?!\.\.\.|["']?\$)[^\s"']{12,}/m,
  ],
];

export function secretFindings(text) {
  return SECRETS.filter(([, pattern]) => pattern.test(text)).map(
    ([label]) => label,
  );
}

export function accessProblems(text) {
  if (text.trim() === "") return ["ACCESS.md is empty"];
  return [
    /\bTODO\b/.test(text) && "ACCESS.md still contains TODO",
    /<[^>\n]+>/.test(text) && "ACCESS.md still contains a <placeholder>",
  ].filter(Boolean);
}
