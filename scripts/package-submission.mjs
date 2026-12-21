// Builds the PA5 ZIP from a clean clone of the tag, with ACCESS.md added.
// Usage: node scripts/package-submission.mjs --access <ACCESS.md> [--tag pa5] [--source <git URL>] [--out <dir>]
import { execFileSync } from "node:child_process";
import console from "node:console";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import {
  accessProblems,
  archiveName,
  claimedTotal,
  forbiddenPaths,
  secretFindings,
} from "./submission-package.mjs";

const { values } = parseArgs({
  options: {
    access: { type: "string" },
    tag: { type: "string", default: "pa5" },
    source: { type: "string" },
    out: { type: "string", default: "." },
  },
});
const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: "utf8", ...options }).trim();
const git = (repo, ...args) => run("git", ["-C", repo, ...args]);
const problems = [];

if (!values.access) throw new Error("Pass --access with the private ACCESS.md");
const access = readFileSync(values.access, "utf8");
problems.push(...accessProblems(access));

const source = values.source ?? git(".", "remote", "get-url", "origin");
const work = mkdtempSync(join(tmpdir(), "leetkob-package-"));
const repo = join(work, "leetkob");
try {
  run("git", [
    "clone",
    "--quiet",
    "--branch",
    values.tag,
    "--single-branch",
    source,
    repo,
  ]);
  const head = git(repo, "rev-parse", "HEAD");
  if (head !== git(repo, "rev-parse", `${values.tag}^{commit}`))
    problems.push(`The clone is not at tag ${values.tag}`);

  const files = git(repo, "ls-files", "-z").split("\0").filter(Boolean);
  for (const path of forbiddenPaths(files))
    problems.push(`Tracked file must not ship: ${path}`);
  for (const path of files) {
    const file = join(repo, path);
    if (statSync(file).size > 2_000_000) continue;
    const text = readFileSync(file, "utf8");
    if (text.includes("\0")) continue;
    for (const finding of secretFindings(text))
      problems.push(`${path}: ${finding}`);
  }

  const total = claimedTotal(
    readFileSync(join(repo, "SELF_ASSESSMENT_REPORT.md"), "utf8"),
  );
  if (total === null)
    problems.push("SELF_ASSESSMENT_REPORT.md has no numeric total");
  if (problems.length > 0)
    throw new Error(`Not packaged:\n- ${problems.join("\n- ")}`);

  copyFileSync(values.access, join(repo, "ACCESS.md"));
  // ACCESS.md must stay ignored so the clone cannot commit it by accident.
  git(repo, "check-ignore", "--quiet", "ACCESS.md");

  const name = archiveName(total);
  const archive = resolve(values.out, name);
  if (existsSync(archive)) throw new Error(`${archive} already exists`);
  if (process.platform === "win32") {
    const tar = join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "tar.exe",
    );
    run(tar, ["-a", "-c", "-f", archive, "leetkob"], { cwd: work });
  } else run("zip", ["-q", "-r", archive, "leetkob"], { cwd: work });

  const listing = (
    process.platform === "win32"
      ? run(
          join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"),
          ["-t", "-f", archive],
        )
      : run("unzip", ["-Z1", archive])
  )
    .replaceAll("\\", "/")
    .split(/\r?\n/);
  for (const entry of [
    "leetkob/.git/HEAD",
    "leetkob/ACCESS.md",
    "leetkob/SELF_ASSESSMENT_REPORT.md",
  ])
    if (!listing.includes(entry)) throw new Error(`${name} lacks ${entry}`);

  console.log(
    `${archive}\ntag ${values.tag} at ${head}\ntotal ${total}, ${listing.length} entries, ${statSync(archive).size} bytes`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
