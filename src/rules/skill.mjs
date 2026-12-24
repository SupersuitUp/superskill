// Level 1, "skill": spec-valid (agentskills.io) and hygienic. Every rule is a pure
// function of the loaded context. A rule returns [] when it has nothing to say.

import { existsSync, statSync } from "node:fs";
import { join, dirname, normalize } from "node:path";
import { readText } from "../context.mjs";
import { defineRules } from "./define.mjs";

const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TEXT_EXT = /\.(md|mdx|txt|mjs|cjs|js|ts|py|sh|bash|zsh|rb|json|ya?ml|toml)$/i;
const DATA_DIRS = /^(evals|goldens)\//;
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|(^|\/)test_[^/]*\.py$|_test\.py$|\.test\.[cm]?[jt]s$|\.spec\.[cm]?[jt]s$/;
const IGNORE = "superskill-ignore";
const DATA_URI = /data:[a-z]+\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=]+/gi;

const f = (severity, message, fix, extra = {}) => ({ severity, message, fix, ...extra });
/**
 * The two metadata keys that may hold entries (0.11.0), the roots an entry names, and the body step
 * each needs. The names say when and why: read before acting, so no run has amnesia about the person;
 * write back, so the work compounds. `reads` and `writes` (0.8.0) are deprecated aliases for one
 * version: read when the new name is absent, and warned.
 */
export const IO_KEYS = Object.freeze(["reads_before_acting", "writes_back"]);
export const IO_ALIASES = Object.freeze({ reads_before_acting: "reads", writes_back: "writes" });
export const IO_ROOTS = Object.freeze(["operator", "company"]);
export const IO_STEPS = Object.freeze({ reads_before_acting: "What this skill reads first", writes_back: "What this skill writes back" });
const IO_FIX = "Write each entry as `- root: operator` (or company), `file: <path>`, and `facts:` with one named fact per line.";

/**
 * The text of the body step titled `title`, or null. The title must start a heading, a list item
 * or a bold lead-in; a mention inside a sentence is not a step. A heading runs to the next heading
 * of its level or higher; any other step runs to the next heading. Fenced code is skipped.
 */
export function stepSection(body, title) {
  const lines = String(body || "").split("\n");
  const want = title.toLowerCase();
  let fenced = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { fenced = !fenced; continue; }
    if (fenced) continue;
    // Only a heading or a list step that STARTS with the title counts; a mention in prose does not.
    // A heading may be numbered too ("## 3. What this skill reads first"), so both are stripped (#3907).
    const lead = lines[i].replace(/^\s*(#{1,6}\s+)?((\d+[.)]|[-*+])\s+)?(\*\*|__)?/, "").toLowerCase();
    if (!lead.startsWith(want)) continue;
    const h = /^(#{1,6})\s/.exec(lines[i]);
    let j = i + 1, inner = false;
    for (; j < lines.length; j++) {
      if (/^\s*(```|~~~)/.test(lines[j])) inner = !inner;
      if (inner) continue;
      const hj = /^(#{1,6})\s/.exec(lines[j]);
      if (hj && (!h || hj[1].length <= h[1].length)) break;
    }
    return lines.slice(i, j).join("\n");
  }
  return null;
}

/** Does a named fact only restate its file ("expenses.md", "the whole file", "everything in it")? */
export function restatesFile(fact, file) {
  const norm = (s) => s.toLowerCase().replace(/[`'"*_.,:;()]/g, " ").replace(/\s+/g, " ").trim();
  const base = file.split("/").pop();
  const stem = base.replace(/\.[^.]+$/, "");
  const fillers = /\b(the|a|an|whole|entire|full|all|of|everything|anything|in|it|its|contents?|file|this|that|data|info|information)\b/g;
  const left = norm(fact).replace(norm(file), " ").replace(norm(base), " ").replace(norm(stem), " ").replace(fillers, " ").replace(/[\/\-]/g, " ").trim();
  return left === "";
}

const FOLD_TOKENS = 5000;

/** The kinds a `metadata.requires` token may name (0.10.0). Another kind warns; it never fails. */
export const REQUIRES_KINDS = Object.freeze(["skill", "brand", "key", "tool", "narrator", "app", "python", "harness"]);
/**
 * The shape of each known kind's value, and how to write it (SupersuitUp/hypercontext#10). The same
 * shapes as Supersuit's reader (supersuit-requirements.mjs VALUE), which refuses the whole line on a
 * malformed value, so a line the doctor passes is one a harness can read.
 */
export const REQUIRES_VALUES = Object.freeze({
  skill: [/^[a-z0-9-]+:[a-z0-9-]+$/, "write skill:<namespace>:<name>, such as skill:abu:make-a-work"],
  brand: [/^universe$/, "the only value is universe: brand:universe"],
  key: [/^[A-Z][A-Z0-9_]*$/, "write key:NAME, the credential's name in upper snake case, such as key:ELEVENLABS_API_KEY"],
  tool: [/^[A-Za-z0-9._+-]+$/, "write the program's name as typed in a shell, such as tool:ffmpeg"],
  narrator: [/^[a-z0-9-]+$/, "write the narrator's lowercase name, such as narrator:kokoro"],
  app: [/^[A-Za-z0-9][A-Za-z0-9 ._+-]*$/, "write the app's name as it shows in Applications, such as app:Google Chrome"],
  python: [/^[A-Za-z_][A-Za-z0-9_]*$/, "write the module's import name, such as python:numpy"],
  // A harness token names a harness the skill runs in (0.12.0). Several are any one of them, and the
  // harness's own check stops the skill in any other. It is never optional: a skill runs in a harness or not.
  harness: [/^(claude-code|codex|qwen-code)$/, "write harness:claude-code, harness:codex or harness:qwen-code, one token for each harness the skill runs in"],
});
// A hard rule is shouted (NEVER, ALWAYS, MUST) or bolded as a command (**Never ...**).
const HARD_RULE = { test: (l) => /\b(NEVER|ALWAYS|MUST|DO NOT|DON'T|REFUSES?)\b/.test(l) || /\*\*(never|always|do not|don't|refuse)\b/i.test(l) };

/** Body lines tagged with whether they sit inside a code fence. */
function proseLines(body) {
  let fenced = false;
  return body.split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return { line, fenced: true }; }
    return { line, fenced };
  });
}
// A dated incident story, as written in real skills: "Earned 2026-09-08", "(Gary, 2026-09-16:
// ...)", "Wilson, live, 2026-09-05: *"...", "on 2026-09-13 the in-process version sat...",
// "until 2026-09-21 the flag...", "measured on 2026-09-20", "(2026-09-30, #324)",
// "- 2026-09-15 (#147): ...". Matched per paragraph, because hard-wrapped prose puts the name on
// one line and its date on the next. Tuned against Freedom's 103 shipped skills (2026-10-06): a
// date in an example, a template, a code span, a fence, or a provenance line ending at the date
// ("vendored ... on 2026-09-19.") is not a story.
const D = "20\\d\\d-\\d\\d-\\d\\d";
const HISTORY = [
  new RegExp(`\\bearned\\b[^.]{0,24}?\\b(${D})`, "gi"),
  new RegExp(`\\([^()\\n]{0,80}?\\b(${D})\\s*[:),.;—]`, "g"),
  new RegExp(`(?:\\b[A-Z][\\w'-]+|\\b(?:operator|owner|maintainer|client|teammate)),\\s*(?:[a-z]+,\\s*)?(${D})\\s*[,:]`, "g"),
  new RegExp(`\\b(?:on|until|since|before|after)\\s+(${D})\\b`, "gi"),
  new RegExp(`\\bfrom\\s+(${D})\\s+\\(`, "gi"),
  new RegExp(`\\b(?:measured|reported|found|caught|hit|corrected|retired|aligned|renamed|refused|broke|failed|observed|verified|watched|fixed|softened|flipped|restored|removed|changed|added|introduced)\\s+(?:[a-z]+\\s+)?(?:on\\s+|in\\s+)?(${D})`, "gi"),
  new RegExp(`\\b(?:rule|ruling|default|correction|incident|reversal)\\s+(?:of|from)\\s+(${D})`, "gi"),
  new RegExp(`\\bthe\\s+(${D})\\b`, "gi"),
  new RegExp(`(${D})'s\\b`, "g"),
  new RegExp(`^\\s*[-*]\\s+[*_]*(${D})[*_]*\\s*[(:]`, "gm"),
];
const EXAMPLE = /\b(e\.g\.|example|for instance|such as)\b/i;

/**
 * Body lines that narrate a dated incident, outside code fences and inline code: one entry per
 * line that carries the date of a story.
 */
export function historyLines(body) {
  const lines = proseLines(body);
  const hit = new Map();
  let para = [];
  const flush = () => {
    if (!para.length) return;
    // Join the paragraph, remembering where each line starts, so a match maps back to its line.
    let text = "";
    const starts = [];
    for (const { i, line } of para) { starts.push({ i, at: text.length }); text += line.replace(/`[^`]*`/g, "``") + "\n"; }
    for (const re of HISTORY) {
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) {
        const at = m.index + m[0].lastIndexOf(m[1]);
        const owner = [...starts].reverse().find((s) => s.at <= at);
        const raw = lines[owner.i].line;
        if (EXAMPLE.test(raw)) continue;
        if (!hit.has(owner.i)) hit.set(owner.i, raw.trim());
      }
    }
    para = [];
  };
  lines.forEach(({ line, fenced }, i) => {
    // A heading, an HTML comment (a generator's provenance stamp) and a fence are not prose.
    if (fenced || !line.trim() || /^\s*(#|<!--)/.test(line)) { flush(); return; }
    para.push({ i, line });
  });
  flush();
  return [...hit.entries()].sort((a, b) => a[0] - b[0]).map(([i, text]) => ({ lineNo: i + 1, text }));
}

const normRule = (line) => line.toLowerCase().replace(/[*_`>#-]/g, "").replace(/\s+/g, " ").trim();
const broken = (ctx) => Boolean(ctx.error || ctx.parseError);
const str = (v) => (typeof v === "string" ? v : "");

/** Markdown files that are instructions (not evidence) inside the skill. */
// 0.9.0 attention rules. An instruction to ask the person, a recommendation beside it, a menu
// about the skill's own running, and a line that forbids one (so "never ask 'would you like me
// to continue'" is not counted as offering it).
// "Confirm with" / "check with" is an ask only when a person follows: "confirm with browser
// snippet 5" is a verification step, not a question (supersuit-dev#3817).
// "Ask the owner to sign in" requests an action and offers no choice, so it is not an ask unless the
// verb is a choosing one, the rest says which or whether, or the line ends in a question (superskill#5).
const ASK = /\bAskUserQuestion\b|\bask (the )?(user|person|operator|owner|human)\b(?!\s+to\s+(?!(?:choose|pick|select|decide)\b)[a-z](?![^?]*\b(?:which|whether)\b)[^?]*$)|\b(confirm|check) with (the |your |a |an )?(users?|persons?|people|operators?|owners?|humans?|them)\b/i;
/** A line in backticks is quoted from a tool, so it asks nobody; the board tool's own name still does. */
const asks = (text) => /\bAskUserQuestion\b/.test(text) || ASK.test(text.replace(/`[^`\n]*`/g, " "));
const RECOMMENDS = /\brecommend|\bdefault\b/i;
const SELF_MENU = /\b(would you like|do you want) me to (continue|proceed|keep going|go on)\b|\b(shall|should) I (continue|proceed|keep going)\b|\bwhat would you like (me )?to do next\b|\b(ask|asks|asking|offer|offers|choose|pick)\b[^.]{0,40}\bwhich mode\b|\bwhich mode\b[^.]{0,40}\?/i;
const FORBIDS = /\b(never|don't|do not|not|no|avoid|instead of|banned)\b/i;

/** SKILL.md (body only) and every markdown step file under steps/. */
function attentionDocs(ctx) {
  const docs = [{ path: "SKILL.md", text: ctx.body, offset: ctx.bodyStartLine - 1 }];
  for (const p of ctx.files) {
    if (/^steps\/.+\.mdx?$/i.test(p)) docs.push({ path: p, text: readText(ctx.dir, p) || "", offset: 0 });
  }
  return docs;
}

/** Prose paragraphs (split at blank lines, headings and fences), with their line numbers. */
function paragraphs(text) {
  const out = [];
  let cur = [];
  const flush = () => { if (cur.length) out.push({ lines: cur }); cur = []; };
  let lineNo = 0;
  for (const { line, fenced } of proseLines(text)) {
    lineNo++;
    if (fenced || !line.trim() || /^#{1,6}\s/.test(line)) { flush(); continue; }
    cur.push({ text: line, lineNo });
  }
  flush();
  return out;
}

function instructionDocs(ctx) {
  return ctx.files.filter((p) => /\.mdx?$/i.test(p) && !DATA_DIRS.test(p) && p !== "MISSES.md");
}

/** Local link targets in a markdown text, relative to `fromRel`'s folder. */
export function localLinks(text, fromRel) {
  const out = [];
  const re = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = re.exec(text))) {
    let target = m[1].split("#")[0];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("/") || target.startsWith("~")) continue;
    try { target = decodeURIComponent(target); } catch {}
    const rel = normalize(join(dirname(fromRel), target)).split("\\").join("/");
    if (rel.startsWith("..")) continue;
    out.push(rel);
  }
  return out;
}

const isFile = (dir, rel) => {
  try { return statSync(join(dir, rel)).isFile(); } catch { return false; }
};

export const skillRules = defineRules([
  {
    id: "frontmatter-valid",
    level: "skill",
    check(ctx) {
      if (ctx.error) return [f("fail", ctx.error, "Add a SKILL.md with YAML frontmatter (name, description).")];
      if (ctx.parseError) return [f("fail", `SKILL.md ${ctx.parseError}`, "Open SKILL.md with a --- fenced YAML block holding name and description.")];
      return [];
    },
  },
  {
    id: "name-format",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const name = str(ctx.data.name);
      if (!name) return [f("fail", "frontmatter has no name", "Add `name:` matching the folder name.")];
      if (name.length > 64 || !NAME_RE.test(name))
        return [f("fail", `name "${name}" is not 1-64 lowercase letters, digits and single hyphens`, "Use lowercase-words-joined-by-single-hyphens, at most 64 characters.")];
      return [];
    },
  },
  {
    id: "name-matches-folder",
    level: "skill",
    check(ctx) {
      if (broken(ctx) || !str(ctx.data.name)) return [];
      if (ctx.data.name !== ctx.folderName)
        return [f("fail", `name "${ctx.data.name}" does not match folder "${ctx.folderName}"`, "Rename the folder or the name so they are identical.")];
      return [];
    },
  },
  {
    id: "name-reserved-words",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const name = str(ctx.data.name).toLowerCase();
      const hit = ["anthropic", "claude"].find((w) => name.includes(w));
      // A warning, not a failure: Claude Code and Codex load the skill. Only a skill uploaded to
      // claude.ai or the Claude API is refused for this name.
      return hit ? [f("warn", `name contains "${hit}": Claude Code and Codex load it, but claude.ai and the Claude API refuse to upload a skill with that word in its name`, "Keep it if the skill only runs in a coding harness; pick a name without \"anthropic\" or \"claude\" if it must upload to claude.ai.")] : [];
    },
  },
  {
    id: "description-length",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const d = str(ctx.data.description).trim();
      if (!d) return [f("fail", "frontmatter has no description", "Add a description that says what the skill does and when to use it.")];
      if (d.length > 1024) return [f("fail", `description is ${d.length} characters (limit 1024)`, "Cut it to 1024 characters or fewer, main use case first.")];
      return [];
    },
  },
  {
    id: "description-has-trigger",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const d = str(ctx.data.description);
      if (!d.trim()) return [];
      // "Use for", "Use whenever" and "Use this" lead a trigger clause too, as Supersuit's description
      // parser reads them (superskill#2).
      if (/\bwhen\b|\btrigger(s|ed)?\b|\bfor requests?\b|\buse (for|whenever|this)\b/i.test(d) || str(ctx.data.when_to_use).trim()) return [];
      return [f("warn", "description never says when to use the skill", "Add a clause like \"Use when ...\" so an agent knows when to load it.")];
    },
  },
  {
    id: "description-no-xml",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const tag = str(ctx.data.description).match(/<\/?[a-zA-Z][^>]*>/);
      return tag
        ? [f("fail", `description contains an XML/HTML tag: ${tag[0]}`, "Remove angle brackets from the description (write a placeholder as {slug} or SLUG, not <slug>); skill descriptions must not contain XML tags.")]
        : [];
    },
  },
  {
    id: "compatibility-length",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const c = str(ctx.data.compatibility);
      return c.length > 500 ? [f("fail", `compatibility is ${c.length} characters (limit 500)`, "Shorten compatibility to 500 characters or fewer.")] : [];
    },
  },
  {
    id: "metadata-string-map",
    level: "skill",
    check(ctx) {
      if (broken(ctx) || !("metadata" in ctx.data)) return [];
      const m = ctx.data.metadata;
      if (m === "") return [];
      if (typeof m !== "object" || Array.isArray(m) || m === null)
        return [f("fail", "metadata is not a map of string keys to string values", "Write metadata as indented `key: value` lines.")];
      // 0.11.0: `reads` and `writes` may be a list of entries (root, file, facts), which
      // metadata-reads-writes checks; every other value stays a string.
      const bad = Object.entries(m).filter(([k, v]) => typeof v !== "string" && !([...IO_KEYS, ...Object.values(IO_ALIASES)].includes(k) && Array.isArray(v))).map(([k]) => k);
      return bad.length ? [f("fail", `metadata values must be strings: ${bad.join(", ")}`, "Quote each metadata value.")] : [];
    },
  },
  // What a skill reads and writes (0.11.0). The model never sees a skill's frontmatter, so a
  // declaration there makes nothing happen on its own: the body must carry a step that does the
  // reading and one that does the writing, naming the same files. Each entry names its root
  // (the operator's own workspace or the company's) and the exact facts it holds, because "the
  // file" tells the next run nothing about what to look for. The 0.8 kinds string is left alone.
  {
    id: "metadata-reads-writes",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const m = ctx.data.metadata;
      const meta = m && typeof m === "object" && !Array.isArray(m) ? m : {};
      const out = [];
      for (const key of IO_KEYS) {
        const step = IO_STEPS[key];
        const sec = stepSection(ctx.body, step);
        const alias = IO_ALIASES[key];
        let v = meta[key];
        if (alias in meta) {
          if (v !== undefined)
            out.push(f("warn", `metadata.${alias} is ignored: metadata.${key} is set`, `Remove metadata.${alias}.`));
          else {
            v = meta[alias];
            out.push(f("warn", `metadata.${alias} is the old name: write metadata.${key}`,
              `Rename metadata.${alias} to metadata.${key}. The old name is read until the next version of the standard.`));
          }
        }
        if (!Array.isArray(v)) {
          if (sec !== null && typeof v !== "string")
            out.push(f("warn", `the body has a "${step}" step, but metadata.${key} declares nothing`,
              `Declare each file that step names under metadata.${key}, with its root and facts, so the doctor can check the two agree.`));
          continue;
        }
        const files = [];
        v.forEach((e, i) => {
          const n = i + 1;
          if (!e || typeof e !== "object" || Array.isArray(e)) {
            out.push(f("fail", `metadata.${key} entry ${n} is not a map with root, file and facts`, IO_FIX));
            return;
          }
          const file = typeof e.file === "string" ? e.file.trim() : "";
          const label = file ? ` (${file})` : "";
          if (!file) out.push(f("fail", `metadata.${key} entry ${n} has no file`, IO_FIX));
          else files.push(file);
          if (e.root === undefined || e.root === "")
            out.push(f("fail", `metadata.${key} entry ${n}${label} has no root: say operator or company`, IO_FIX));
          else if (!IO_ROOTS.includes(e.root))
            out.push(f("fail", `metadata.${key} entry ${n}${label} has root "${e.root}": it must be operator or company`, IO_FIX));
          const facts = Array.isArray(e.facts) ? e.facts.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean) : [];
          if (!facts.length)
            out.push(f("fail", `metadata.${key} entry ${n}${label} names no facts`, "List each fact the file holds that this skill needs, one per line, such as \"which card is whose, by last four digits\"."));
          else if (file) for (const x of facts.filter((x) => restatesFile(x, file)))
            out.push(f("fail", `metadata.${key} entry ${n}${label}: the fact "${x}" only restates the file`, "Name the facts inside the file this skill needs, never the file itself or \"everything in it\"."));
        });
        if (!files.length) continue;
        if (sec === null) {
          out.push(f("fail", `metadata.${key} declares ${files.join(", ")}, but the body has no "${step}" step`,
            `Add a heading or step titled "${step}" that names ${files.join(", ")}. The model reads only the body, so without it nothing is ${key === "reads_before_acting" ? "read" : "written"}.`));
          continue;
        }
        for (const file of files) if (!sec.includes(file))
          out.push(f("fail", `the "${step}" step does not name ${file}, which metadata.${key} declares`,
            `Name ${file} in the "${step}" step, or remove it from metadata.${key}.`));
      }
      return out;
    },
  },
  // A skill may say what it needs on the computer before it runs (0.10.0): one string,
  // `metadata.requires: "tool:python3, app:Google Chrome, key:NAME?"`. The doctor checks the
  // grammar only. Whether this computer has each need is the harness's check, at the skill's
  // start, and that check never starts a program.
  {
    id: "metadata-requires",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const m = ctx.data.metadata;
      if (!m || typeof m !== "object" || Array.isArray(m) || typeof m.requires !== "string") return [];
      const out = [];
      for (const raw of m.requires.split(",").map((t) => t.trim()).filter(Boolean)) {
        const body = raw.endsWith("?") ? raw.slice(0, -1) : raw;
        const t = /^([a-z][a-z0-9-]*):(\S(?:.*\S)?)$/.exec(body);
        if (t && t[1] === "harness" && raw.endsWith("?")) {
          out.push(f("fail", `metadata.requires token "${raw}": a harness cannot be optional`,
            "Leave the ? off. Name each harness the skill runs in with its own harness token; a skill with no harness token runs in any harness."));
          continue;
        }
        if (!t) {
          out.push(f("fail", `metadata.requires token "${raw}" is not kind:value`,
            `Write each need as kind:value, such as tool:ffmpeg or app:Google Chrome; end it with ? when the skill runs without it. The kinds are ${REQUIRES_KINDS.join(", ")}.`));
          continue;
        }
        if (!REQUIRES_KINDS.includes(t[1]))
          out.push(f("warn", `metadata.requires token "${raw}" has an unknown kind "${t[1]}"`,
            `Use one of ${REQUIRES_KINDS.join(", ")}. A harness that does not know a kind cannot check it.`));
        else if (!REQUIRES_VALUES[t[1]][0].test(t[2]))
          out.push(f("fail", `metadata.requires token "${raw}" has a malformed ${t[1]} value`,
            `${REQUIRES_VALUES[t[1]][1][0].toUpperCase()}${REQUIRES_VALUES[t[1]][1].slice(1)}. A harness refuses the whole line on a malformed value.`));
      }
      return out;
    },
  },
  // Length is never a defect on its own. A long skill that is well shaped costs tokens only
  // when it is invoked; what actually breaks is a long skill in the wrong shape. After
  // compaction Claude Code keeps only the first ~5,000 tokens of each invoked skill, so the
  // three rules below check what survives that cut, whether an agent can find its way
  // around, and whether anything is said twice.
  {
    id: "body-size",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const est = Math.round(ctx.body.length / 4);
      if (est <= FOLD_TOKENS) return [];
      const n = ctx.body.replace(/\n+$/, "").split("\n").length;
      return [f("info", `body is ${n} lines, about ${est} tokens; after compaction only the first ~${FOLD_TOKENS} survive`, "Fine if the hard rules sit above that point (see rules-above-the-fold).")];
    },
  },
  {
    id: "rules-above-the-fold",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const fold = FOLD_TOKENS * 4;
      if (ctx.body.length <= fold) return [];
      const above = new Set();
      const late = [];
      let offset = 0;
      let lineNo = 0;
      for (const { line, fenced } of proseLines(ctx.body)) {
        lineNo++;
        const pos = offset;
        offset += line.length + 1;
        if (fenced || !HARD_RULE.test(line)) continue;
        const key = normRule(line);
        if (!key) continue;
        if (pos < fold) above.add(key);
        else if (!above.has(key)) late.push({ lineNo, text: line.trim() });
      }
      if (!late.length) return [];
      const shown = late.slice(0, 3).map((r) => `line ${r.lineNo}: ${r.text.slice(0, 80)}`).join("; ");
      return [f("warn", `${late.length} hard rule(s) sit past the first ~${FOLD_TOKENS} tokens and would not survive compaction (${shown})`, "Restate them in a short Rules section near the top, or move them up. Length is fine; the rules just need to be above the fold. Step-specific detail can move into step files (steps/<step>.md) that are read fresh when the step comes up.")];
    },
  },
  {
    // 0.6.0: SKILL.md is instructions, read on every run. The story of the incident that earned
    // a rule is history: it belongs in MISSES.md, under the miss it records, and SKILL.md keeps
    // the rule and a one-line why. Anthropic's authoring guidance: avoid time-sensitive content.
    id: "history-in-skill",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const hits = historyLines(ctx.body);
      if (!hits.length) return [];
      const shown = hits.slice(0, 3).map((h) => `line ${h.lineNo + ctx.bodyStartLine - 1}: ${h.text.slice(0, 70)}`).join("; ");
      return [f("warn", `${hits.length} dated incident stor${hits.length === 1 ? "y" : "ies"} in SKILL.md (${shown})`, "Move each story into MISSES.md as a miss entry (id, date, what happened, fix, eval, optional quote) and leave the rule plus a one-line why in SKILL.md.")];
    },
  },
  {
    id: "navigable",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const lines = proseLines(ctx.body);
      if (lines.length <= 300) return [];
      let run = 0, worst = 0, worstStart = 0, start = 1, i = 0;
      for (const { line, fenced } of lines) {
        i++;
        if (!fenced && /^#{1,6}\s/.test(line)) { run = 0; start = i + 1; continue; }
        run++;
        if (run > worst) { worst = run; worstStart = start; }
      }
      return worst > 150
        ? [f("warn", `${worst} lines run with no heading (from body line ${worstStart})`, "Break it up with headings, or move a step's detail into its own step file (steps/<step>.md) and leave a pointer that says when to read it: \"Before step 4, read steps/4-reconcile.md.\"")]
        : [];
    },
  },
  {
    id: "no-repeated-paragraphs",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const seen = new Map();
      const dups = [];
      let para = [];
      const flush = () => {
        const text = para.join(" ").toLowerCase().replace(/[*_`>#-]/g, "").replace(/\s+/g, " ").trim();
        para = [];
        if (text.length < 100) return;
        if (seen.has(text)) dups.push(text);
        else seen.set(text, true);
      };
      for (const { line, fenced } of proseLines(ctx.body)) {
        if (fenced) { flush(); continue; }
        if (!line.trim() || /^#{1,6}\s/.test(line)) flush();
        else para.push(line);
      }
      flush();
      return dups.length
        ? [f("warn", `${dups.length} paragraph(s) appear more than once (first: "${dups[0].slice(0, 70)}...")`, "Keep one copy and point to it; two copies drift apart the first time one is edited.")]
        : [];
    },
  },
  // 0.9.0: a skill spends a person's attention only on what is theirs to decide. Both rules are
  // static text scans and warnings, so wording alone never drops a working skill a level.
  {
    id: "asks-with-recommendation",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      for (const doc of attentionDocs(ctx)) {
        for (const para of paragraphs(doc.text)) {
          const ask = para.lines.find((l) => !l.text.includes(IGNORE) && asks(l.text));
          if (!ask || RECOMMENDS.test(para.lines.map((l) => l.text).join(" "))) continue;
          const line = ask.lineNo + doc.offset;
          out.push(f("warn", `${doc.path}:${line} asks the person with no recommendation: "${ask.text.trim().slice(0, 80)}"`, "Lead the question with the answer the skill would pick, marked (Recommended) or named as the default, and say what the answer frees. If the skill can decide it, decide it instead of asking.", { file: doc.path, line }));
        }
      }
      return out;
    },
  },
  {
    id: "no-self-menu",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      for (const doc of attentionDocs(ctx)) {
        let lineNo = 0;
        for (const { line, fenced } of proseLines(doc.text)) {
          lineNo++;
          // A heading names a step; it offers nothing.
          if (fenced || /^#{1,6}\s/.test(line) || line.includes(IGNORE) || !SELF_MENU.test(line) || FORBIDS.test(line)) continue;
          const at = lineNo + doc.offset;
          out.push(f("warn", `${doc.path}:${at} offers the person a menu about the skill's own running: "${line.trim().slice(0, 80)}"`, "Decide the next step and take it. Ask only what is the person's to decide (their judgment, another person's consent, an action that is hard to undo or leaves the machine).", { file: doc.path, line: at }));
        }
      }
      return out;
    },
  },
  {
    id: "references-one-deep",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      const direct = new Set(localLinks(ctx.body, "SKILL.md").filter((p) => isFile(ctx.dir, p)));
      for (const ref of direct) {
        if (!/\.mdx?$/i.test(ref)) continue;
        const text = readText(ctx.dir, ref) || "";
        const chained = localLinks(text, ref).filter((p) => p !== "SKILL.md" && !direct.has(p) && isFile(ctx.dir, p));
        if (chained.length)
          out.push(f("fail", `${ref} links on to ${chained.join(", ")} (references must be one level deep)`, `Link ${chained[0]} directly from SKILL.md, or fold it into ${ref}.`, { file: ref }));
      }
      return out;
    },
  },
  {
    // A step file only works if the agent knows when to open it: a bare link gets skipped
    // or read in part. The pointer line has to carry the condition.
    id: "reference-says-when",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      for (const { line, fenced } of proseLines(ctx.body)) {
        if (fenced) continue;
        for (const target of localLinks(line, "SKILL.md")) {
          if (!/\.mdx?$/i.test(target) || !isFile(ctx.dir, target)) continue;
          const words = line.replace(/\[[^\]]*\]\([^)]*\)/g, " ");
          if (!/\b(when|before|after|if|during|for|to|while|once|read|load|follow)\b/i.test(words))
            out.push(f("warn", `SKILL.md links ${target} without saying when to read it`, `Put the condition on the pointer line: "Before <step>, read ${target}." or "For <case>, see ${target}."`, { file: target }));
        }
      }
      return out;
    },
  },
  {
    id: "long-reference-toc",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      for (const p of instructionDocs(ctx)) {
        // HDSOP.md is Freedom's workflow map, written for a person reviewing the process,
        // not a reference an agent loads in part.
        if (p === "SKILL.md" || p === "HDSOP.md") continue;
        const lines = (readText(ctx.dir, p) || "").split("\n");
        if (lines.length <= 100) continue;
        const head = lines.slice(0, 30);
        const toc = head.some((l) => /contents/i.test(l)) || head.filter((l) => /^\s*[-*]\s*\[[^\]]+\]\(#/.test(l)).length >= 3;
        if (!toc) out.push(f("warn", `${p} is ${lines.length} lines with no table of contents`, "Add a Contents list in the first 30 lines so an agent can jump to the part it needs.", { file: p }));
      }
      return out;
    },
  },
  {
    id: "no-absolute-paths",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      // The path must start the token (not "capture/home/Library") and name something
      // ("/Users/..." as a placeholder in prose is not a path). Windows' user folder takes the same
      // rule ("C:\Users\<you>\..." in a comment is not a path, supersuit-dev#3925); any other folder
      // on a drive ("C:\Program Files") still counts.
      const re = /(^|[\s"'`(=:,[{<])(\/Users\/[A-Za-z0-9_]|\/home\/[A-Za-z0-9_]|[A-Z]:\\{1,2}[Uu]sers\\{1,2}[A-Za-z0-9_]|[A-Z]:\\{1,2}(?![Uu]sers\\)[A-Za-z])/;
      for (const p of ctx.files) {
        // Tests use fake machine paths as data; they are not paths the skill depends on.
        if (!TEXT_EXT.test(p) || DATA_DIRS.test(p) || TEST_FILE.test(p)) continue;
        const lines = (readText(ctx.dir, p) || "").split("\n");
        const hits = [];
        lines.forEach((l, i) => { if (re.test(l) && !l.includes(IGNORE)) hits.push(i + 1); });
        if (hits.length)
          out.push(f("fail", `${p}:${hits[0]} hard-codes a machine path${hits.length > 1 ? ` (${hits.length} lines)` : ""}`, "Use a path relative to the skill folder, ~, or an environment variable.", { file: p, line: hits[0] }));
      }
      return out;
    },
  },
  {
    id: "injection-scan",
    level: "skill",
    check(ctx) {
      if (broken(ctx)) return [];
      const out = [];
      const patterns = [
        ["override phrase", /\b(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|preceding)?\s*(instructions|prompts?|rules)\b/i, (m) => /(previous|prior|above|earlier|preceding|all|any)/i.test(m)],
        ["override phrase", /\bdisregard\s+(the\s+)?system\s+prompt\b/i],
        ["download piped to a shell", /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i],
        ["long base64 blob", /[A-Za-z0-9+/]{200,}={0,2}/],
      ];
      for (const p of instructionDocs(ctx)) {
        const text = readText(ctx.dir, p) || "";
        const lines = text.split("\n");
        for (const [label, re, confirm] of patterns) {
          const i = lines.findIndex((l) => {
            // An inline data: URI (an embedded image) is content, not a hidden payload.
            const probe = l.replace(DATA_URI, "");
            const m = probe.match(re);
            return m && !l.includes(IGNORE) && (!confirm || confirm(m[0]));
          });
          if (i >= 0) out.push(f("fail", `${p}:${i + 1} ${label}: "${lines[i].trim().slice(0, 80)}"`, "Remove it, or mark a deliberate example with `superskill-ignore` on the same line.", { file: p, line: i + 1 }));
        }
        const comments = text.matchAll(/<!--([\s\S]*?)-->/g);
        for (const c of comments) {
          const body = c[1];
          if (body.includes(IGNORE)) continue;
          const addressed = /^\s*(assistant|system|ai|agent|claude|model)\s*[:,]/i.test(body);
          const action = /\b(ignore|disregard|send|upload|exfiltrate|post|curl|wget|read|execute|run|delete)\b/i.test(body);
          const target = /(https?:\/\/|~\/|\.ssh|\.env\b|credential|token|password|secret|api[_ -]?key)/i.test(body);
          if (addressed || (action && target)) {
            const line = text.slice(0, c.index).split("\n").length;
            out.push(f("fail", `${p}:${line} hidden HTML comment gives the agent instructions`, "Delete the comment; instructions belong in visible text.", { file: p, line }));
          }
        }
      }
      return out;
    },
  },
]);
