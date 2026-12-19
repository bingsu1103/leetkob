import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

function git(...args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

// Local archives may lack Git. Never attribute modified build inputs to HEAD.
const sha = git("rev-parse", "--verify", "HEAD");
const clean =
  sha &&
  /^[a-f0-9]{40}$/.test(sha) &&
  git("diff", "--quiet", "HEAD", "--") === "" &&
  git(
    "ls-files",
    "--others",
    "--exclude-standard",
    "--",
    "backend",
    "frontend",
    "scripts",
    "sandbox",
  ) === "";
writeFileSync("dist/revision", clean ? sha : "unknown");
