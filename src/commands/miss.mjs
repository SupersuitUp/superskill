import { readFileSync } from "node:fs";
import { parseArgs, clock, UsageError } from "../args.mjs";
import { skillDir, today } from "./common.mjs";
import { readMisses, appendMisses, mintMissId } from "../misses.mjs";

export const help = `superskill miss <skill> "<what happened>" [--expected "<what should have>"] [--quote "<what they said>"] [--date YYYY-MM-DD]
superskill miss <skill> --text-file <file> [--expected-file <file>] [--quote-file <file>] [--date YYYY-MM-DD]
superskill miss import <skill> --freedom-ledger [--ledger <file>]

Log a time the skill got something wrong. The entry opens today (or on --date, for a story
from the past); an open miss blocks the superskill level. Close it with \`superskill fix\`.
This is also where the story behind a rule goes: SKILL.md keeps the rule and a one-line why.

Each text can come from a file instead (--text-file, --expected-file, --quote-file), read and
trimmed, for a session whose guard refuses a command line by the words in it. Give each text
one way, never both.
`;

/** One field's text: inline, or read from its file, never both; a named file must exist and say something. */
function field(inline, file, name, flag) {
  if (file === undefined) return inline;
  if (inline !== undefined) throw new UsageError(`give the ${name} either inline or with --${flag}, not both`);
  if (file === true || !String(file).trim()) throw new UsageError(`--${flag} needs a file`);
  let text;
  try { text = readFileSync(file, "utf8"); } catch { throw new UsageError(`--${flag}: cannot read ${file}`); }
  if (!text.trim()) throw new UsageError(`--${flag}: ${file} is empty`);
  return text.trim();
}

export async function run(argv) {
  if (argv[0] === "import") return (await import("./import.mjs")).run(argv.slice(1));
  const a = parseArgs(argv);
  if (a.flags.help) { process.stdout.write(help); return 0; }
  const dir = skillDir(a._[0], "miss");
  const what = (field(a._[1], a.flags["text-file"], "description", "text-file") || "").trim();
  if (!what) throw new UsageError('miss needs a description: superskill miss <skill> "<what happened>", or --text-file <file>');
  const expected = field(a.flags.expected, a.flags["expected-file"], "expected", "expected-file") || "";
  const quote = field(a.flags.quote, a.flags["quote-file"], "quote", "quote-file") || "";
  const misses = readMisses(dir) || [];
  const date = a.flags.date || today(clock(a.flags));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new UsageError("--date must be YYYY-MM-DD");
  const id = mintMissId(misses, date);
  appendMisses(dir, [{ id, date, status: "open", what, expected, quote }]);
  process.stdout.write(`${id} logged (open). Close it with: superskill fix ${a._[0]} ${id} --eval <id>\n`);
  return 0;
}
