import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, clock, UsageError } from "../args.mjs";
import { skillDir, today, refuse } from "./common.mjs";
import { parseSkillFile } from "../frontmatter.mjs";
import { readGoldens } from "../goldens.mjs";
import { mintId } from "../ids.mjs";

export const help = `superskill eval add <skill> --prompt "<request>" --expect "<check>" [--expect ...]
                   [--expected-output "<what good looks like>"] [--id <id>] [--prompt-file <file>]

Add one case to evals/evals.json and print its id, to pass to \`superskill fix --eval <id>\`.
The id is e-<YYYYMMDD>-<6 random hex> unless --id names one, so two branches that each add a
case never take the same id. Give --expect once for each check: contains:<text>,
regex:<pattern>, file_exists:<path>, or a plain statement a grader can check. --prompt-file
reads the request from a file, for a session whose guard refuses a command line by its words.
Refuses an --id that is already a case or a golden.
`;

/** Every value of a repeatable flag, and argv without it. */
function takeAll(argv, flag) {
  const vals = [], rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === `--${flag}`) { if (i + 1 >= argv.length) throw new UsageError(`--${flag} needs a value`); vals.push(argv[++i]); }
    else if (a.startsWith(`--${flag}=`)) vals.push(a.slice(flag.length + 3));
    else rest.push(a);
  }
  return { vals, rest };
}

export async function run(argv) {
  if (argv[0] !== "add") {
    if (argv.includes("--help") || argv.includes("-h") || !argv.length) { process.stdout.write(help); return 0; }
    throw new UsageError('eval takes "add": superskill eval add <skill> --prompt "..." --expect "..."');
  }
  const { vals: expectations, rest } = takeAll(argv.slice(1), "expect");
  const a = parseArgs(rest);
  if (a.flags.help) { process.stdout.write(help); return 0; }
  const dir = skillDir(a._[0], "eval add");
  let prompt = a.flags.prompt;
  if (a.flags["prompt-file"] !== undefined) {
    if (prompt !== undefined) throw new UsageError("give the prompt either inline or with --prompt-file, not both");
    try { prompt = readFileSync(a.flags["prompt-file"], "utf8"); } catch { throw new UsageError(`--prompt-file: cannot read ${a.flags["prompt-file"]}`); }
  }
  prompt = String(prompt ?? "").trim();
  if (!prompt || prompt === "true") throw new UsageError("eval add needs --prompt: the request the case sends");
  if (!expectations.length || expectations.some((e) => !String(e).trim())) throw new UsageError("eval add needs at least one --expect: a check the output must pass");

  const path = join(dir, "evals", "evals.json");
  let doc;
  if (existsSync(path)) {
    try { doc = JSON.parse(readFileSync(path, "utf8")); } catch (e) { return refuse(`evals/evals.json is not valid JSON: ${e.message}`); }
  } else doc = { skill_name: parseSkillFile(readFileSync(join(dir, "SKILL.md"), "utf8")).data.name || "", evals: [] };
  const list = Array.isArray(doc) ? doc : Array.isArray(doc.evals) ? doc.evals : (doc.evals = []);
  const taken = new Set(list.map((c) => String(c?.id)));
  for (const g of readGoldens(dir)) taken.add(String(g.id));
  let id;
  if (a.flags.id !== undefined && a.flags.id !== true) {
    id = String(a.flags.id).trim();
    if (!id) throw new UsageError("--id needs a value");
    if (taken.has(id)) return refuse(`eval ${id} is already a case or a golden in ${a._[0]}`);
  } else id = mintId("e", today(clock(a.flags)), taken);
  list.push({ id, prompt, expected_output: a.flags["expected-output"] && a.flags["expected-output"] !== true ? String(a.flags["expected-output"]) : "", files: [], expectations });
  mkdirSync(join(dir, "evals"), { recursive: true });
  const indent = existsSync(path) ? (readFileSync(path, "utf8").match(/\n( +)\S/) || [, "  "])[1].length : 2;
  writeFileSync(path, JSON.stringify(doc, null, indent) + "\n");
  process.stdout.write(`eval ${id} added to evals/evals.json. Close a miss with it: superskill fix ${a._[0]} <miss-id> --eval ${id}\n`);
  return 0;
}
