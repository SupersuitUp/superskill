import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs, UsageError } from "../args.mjs";
import { mergeMissesText, mergeEvalsText, duplicateIds } from "../merge.mjs";

export const help = `superskill merge-driver --install [--repo <dir>] [--command "<how git runs superskill>"]
superskill merge-driver <base> <ours> <theirs> [<path>]

Keep both sides' new misses and eval cases when git merges two branches. Two branches from one
base that each log a miss both append to the end of MISSES.md and evals/evals.json, and git's line
merge calls that a conflict. This driver merges those two files entry by entry: an entry one side
changed takes that side, entries both sides added are both kept, and only one entry changed two
different ways stops the merge for a person.

--install   wires it into a repo: adds "MISSES.md merge=superskill" and
            "**/evals/evals.json merge=superskill" to the repo's .gitattributes (commit that
            file) and sets merge.superskill.driver in the repo's git config (each clone runs
            --install once; a clone without it merges these files line by line, as before).
            --command sets how git starts superskill; the default is this copy, by full path.

The second form is what git runs. It tries git's own line merge first and keeps it when it is
clean and leaves no id twice, so a file's formatting survives; otherwise it merges by entry. On a
real conflict it writes the usual conflict markers and exits 1.
`;

const ATTRS = ["MISSES.md merge=superskill", "**/evals/evals.json merge=superskill"];

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.error) throw new UsageError(`git is not available: ${r.error.message}`);
  return r;
}

function install(a) {
  const start = resolve(a.flags.repo && a.flags.repo !== true ? a.flags.repo : ".");
  const top = git(start, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) throw new UsageError(`not inside a git repo: ${start}`);
  const root = top.stdout.trim();
  const bin = fileURLToPath(new URL("../../bin/superskill.mjs", import.meta.url));
  const command = a.flags.command && a.flags.command !== true ? String(a.flags.command) : `node ${JSON.stringify(bin)}`;
  git(root, ["config", "merge.superskill.name", "superskill: keep both sides' misses and eval cases"]);
  git(root, ["config", "merge.superskill.driver", `${command} merge-driver %O %A %B %P`]);
  const p = join(root, ".gitattributes");
  let text = existsSync(p) ? readFileSync(p, "utf8") : "";
  const have = new Set(text.split("\n").map((l) => l.trim()));
  const add = ATTRS.filter((l) => !have.has(l));
  if (add.length) {
    if (text && !text.endsWith("\n")) text += "\n";
    writeFileSync(p, text + add.join("\n") + "\n");
  }
  process.stdout.write(`merge driver set in ${root}/.git config${add.length ? `; added ${add.length} line${add.length === 1 ? "" : "s"} to .gitattributes (commit it)` : "; .gitattributes already had it"}\n`);
  return 0;
}

export async function run(argv) {
  const a = parseArgs(argv, ["install"]);
  if (a.flags.help) { process.stdout.write(help); return 0; }
  if (a.flags.install) return install(a);
  const [base, ours, theirs, path = ""] = a._;
  if (!base || !ours || !theirs) throw new UsageError("merge-driver needs <base> <ours> <theirs>, or --install");
  const name = basename(path || ours);
  const kind = name === "MISSES.md" ? "misses" : name === "evals.json" ? "evals" : null;
  // git's own line merge first: kept when clean and no id appears twice.
  const line = spawnSync("git", ["merge-file", "-p", ours, base, theirs], { encoding: "utf8" });
  if (line.status === 0 && (!kind || !duplicateIds(kind, line.stdout).length)) {
    writeFileSync(ours, line.stdout);
    return 0;
  }
  if (kind) {
    const read = (f) => readFileSync(f, "utf8");
    const r = (kind === "misses" ? mergeMissesText : mergeEvalsText)(read(base), read(ours), read(theirs));
    if (!r.conflict) { writeFileSync(ours, r.text); return 0; }
    process.stderr.write(`superskill merge-driver: ${path || ours}: ${r.why}\n`);
  }
  // A real conflict: leave git's markers for a person.
  spawnSync("git", ["merge-file", "-L", "ours", "-L", "base", "-L", "theirs", ours, base, theirs], { encoding: "utf8" });
  return 1;
}
