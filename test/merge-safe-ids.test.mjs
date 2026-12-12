// superskill#3: miss and eval ids were max+1 at write time, so two branches that each logged a miss
// on one skill took the same id and conflicted on MISSES.md and evals/evals.json. New ids carry a
// date and random hex and cannot collide; old ids (m1, 9) still read; and `superskill merge-driver`
// keeps both sides' new entries when git merges the two files. Each GUARD was broken on purpose and
// seen red.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseMisses, nextMissId, mintMissId } from "../src/misses.mjs";
import { readEvals } from "../src/evals.mjs";
import { guardProblem } from "../src/guards.mjs";
import { mergeMissesText, mergeEvalsText } from "../src/merge.mjs";
import { BIN, copySkill, tmp } from "./helpers.mjs";
import { cpSync, mkdirSync } from "node:fs";
import { skill } from "./helpers.mjs";

const ENV = { ...process.env, SUPERSKILL_NOW: "2026-11-01T12:00:00Z", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const run = (cwd, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8", env: ENV });
const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: ENV });
  return r;
};
const NEW_MISS = /^m-\d{8}-[0-9a-f]{6}$/;
const NEW_EVAL = /^e-\d{8}-[0-9a-f]{6}$/;

const LEGACY = `# Misses

## m1 · 2026-09-20 · fixed
- What happened: A task listed twice showed up twice.
- Fix: a1b2c3d
- Eval: 1

## m13 · 2026-10-01 · open
- What happened: Something else.
- Fix:
- Eval:
`;

test("GUARD: a new miss id is dated and random, never max+1", () => {
  const misses = parseMisses(LEGACY);
  const a = mintMissId(misses, "2026-11-01");
  const b = mintMissId(misses, "2026-11-01");
  assert.match(a, NEW_MISS);
  assert.ok(a.startsWith("m-20261101-"));
  assert.notEqual(a, b);
  // the old helper still answers the old question, for callers that pinned it
  assert.equal(nextMissId(misses), "m14");
});

test("GUARD: both id forms parse, so old files stay readable", () => {
  const text = LEGACY + "\n## m-20261101-a1b2c3 · 2026-11-01 · open\n- What happened: New.\n- Fix:\n- Eval:\n";
  assert.deepEqual(parseMisses(text).map((m) => m.id), ["m1", "m13", "m-20261101-a1b2c3"]);
});

test("superskill miss writes a merge-safe id and superskill fix closes it", () => {
  const dir = copySkill("valid-basic");
  const r = run(dir, "miss", dir, "It did the wrong thing.");
  assert.equal(r.status, 0, r.stderr);
  const id = (r.stdout.match(/^(\S+) logged/) || [])[1];
  assert.match(id, NEW_MISS);
  const e = run(dir, "eval", "add", dir, "--prompt", "Do the thing for Atlas.", "--expect", "contains:Atlas", "--expect", "Mentions Atlas once");
  assert.equal(e.status, 0, e.stderr);
  const evalId = (e.stdout.match(/^eval (\S+) added/) || [])[1];
  assert.match(evalId, NEW_EVAL);
  const c = readEvals(dir).cases.find((x) => String(x.id) === evalId);
  assert.deepEqual(c.assertions, ["contains:Atlas", "Mentions Atlas once"]);
  const f = run(dir, "fix", dir, id, "--eval", evalId);
  assert.equal(f.status, 0, f.stderr);
  const m = parseMisses(readFileSync(join(dir, "MISSES.md"), "utf8")).find((x) => x.id === id);
  assert.equal(m.status, "fixed");
  assert.equal(m.eval, evalId);
});

test("superskill eval add refuses an id that is taken and needs a prompt and a check", () => {
  const dir = copySkill("valid-basic");
  assert.equal(run(dir, "eval", "add", dir, "--prompt", "p", "--expect", "x", "--id", "named-case").status, 0);
  const again = run(dir, "eval", "add", dir, "--prompt", "p", "--expect", "x", "--id", "named-case");
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already/);
  assert.equal(run(dir, "eval", "add", dir, "--expect", "x").status, 2);
  assert.equal(run(dir, "eval", "add", dir, "--prompt", "p").status, 2);
});

// ---- the merge driver, as text

const block = (id, date, status, what, ev = "") => `## ${id} · ${date} · ${status}\n- What happened: ${what}\n- Fix: ${status === "fixed" ? "abc" : ""}\n- Eval: ${ev}\n`;

test("GUARD: two sides that each append a miss both survive the merge", () => {
  const base = LEGACY;
  const ours = base + "\n" + block("m-20261101-aaaaaa", "2026-11-01", "open", "Ours.");
  const theirs = base + "\n" + block("m-20261101-bbbbbb", "2026-11-01", "open", "Theirs.");
  const r = mergeMissesText(base, ours, theirs);
  assert.equal(r.conflict, false);
  assert.deepEqual(parseMisses(r.text).map((m) => m.id), ["m1", "m13", "m-20261101-aaaaaa", "m-20261101-bbbbbb"]);
});

test("GUARD: two sides that each took the same old id keep both, theirs renamed", () => {
  const base = LEGACY;
  const ours = base + "\n" + block("m14", "2026-11-01", "open", "Ours.");
  const theirs = base + "\n" + block("m14", "2026-11-01", "open", "Theirs.");
  const r = mergeMissesText(base, ours, theirs);
  assert.equal(r.conflict, false);
  const got = parseMisses(r.text);
  assert.equal(got.length, 4);
  assert.equal(got[2].id, "m14");
  assert.equal(got[2].what, "Ours.");
  assert.match(got[3].id, NEW_MISS);
  assert.equal(got[3].what, "Theirs.");
});

test("a fix to the last miss and a new miss on the other side both land", () => {
  const base = LEGACY;
  const ours = base.replace("## m13 · 2026-10-01 · open\n- What happened: Something else.\n- Fix:\n- Eval:", "## m13 · 2026-10-01 · fixed\n- What happened: Something else.\n- Fix: def\n- Eval: 1");
  const theirs = base + "\n" + block("m-20261101-bbbbbb", "2026-11-01", "open", "Theirs.");
  const r = mergeMissesText(base, ours, theirs);
  assert.equal(r.conflict, false);
  const got = parseMisses(r.text);
  assert.deepEqual(got.map((m) => `${m.id}:${m.status}:${m.eval}`), ["m1:fixed:1", "m13:fixed:1", "m-20261101-bbbbbb:open:"]);
});

test("two sides that change one miss differently are a conflict", () => {
  const base = LEGACY;
  const ours = base.replace("- Eval:\n", "- Eval: 1\n").replace("· 2026-10-01 · open", "· 2026-10-01 · fixed");
  const theirs = base.replace("- Eval:\n", "- Eval: 2\n").replace("· 2026-10-01 · open", "· 2026-10-01 · fixed");
  assert.equal(mergeMissesText(base, ours, theirs).conflict, true);
});

const evals = (...cases) => JSON.stringify({ skill_name: "x", evals: cases }, null, 2) + "\n";
const kase = (id, prompt) => ({ id, prompt, expected_output: "", files: [], expectations: ["contains:x"] });

test("GUARD: two sides that each append an eval both survive the merge", () => {
  const base = evals(kase(1, "one"));
  const ours = evals(kase(1, "one"), kase("e-20261101-aaaaaa", "ours"));
  const theirs = evals(kase(1, "one"), kase("e-20261101-bbbbbb", "theirs"));
  const r = mergeEvalsText(base, ours, theirs);
  assert.equal(r.conflict, false);
  assert.deepEqual(JSON.parse(r.text).evals.map((c) => c.id), [1, "e-20261101-aaaaaa", "e-20261101-bbbbbb"]);
});

test("two sides that each took the same old eval id with different cases are a conflict", () => {
  const base = evals(kase(1, "one"));
  const r = mergeEvalsText(base, evals(kase(1, "one"), kase(2, "ours")), evals(kase(1, "one"), kase(2, "theirs")));
  assert.equal(r.conflict, true);
  assert.match(r.why, /2/);
});

// ---- the issue's regression test, with real git

function repoWithSkill() {
  const root = tmp("superskill-merge-");
  const dir = join(root, "skills", "valid-basic");
  mkdirSync(join(root, "skills"), { recursive: true });
  cpSync(skill("valid-basic"), dir, { recursive: true });
  writeFileSync(join(dir, "MISSES.md"), LEGACY);
  if (!existsSync(join(dir, "evals", "evals.json"))) {
    mkdirSync(join(dir, "evals"), { recursive: true });
    writeFileSync(join(dir, "evals", "evals.json"), evals(kase(1, "one")));
  }
  git(root, "init", "-q", "-b", "main");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "base");
  return { root, dir };
}

function branchLogsAndFixesAMiss(root, dir, name, words) {
  assert.equal(git(root, "checkout", "-q", "-b", name, "main").status, 0);
  const m = run(root, "miss", dir, words);
  const id = (m.stdout.match(/^(\S+) logged/) || [])[1];
  const e = run(root, "eval", "add", dir, "--prompt", words, "--expect", "contains:x");
  const evalId = (e.stdout.match(/^eval (\S+) added/) || [])[1];
  assert.equal(run(root, "fix", dir, id, "--eval", evalId).status, 0);
  git(root, "commit", "-qam", name);
  git(root, "checkout", "-q", "main");
  return { id, evalId };
}

test("GUARD: two branches that each log and fix a miss on one skill merge with no conflict", () => {
  const { root, dir } = repoWithSkill();
  const inst = run(root, "merge-driver", "--install");
  assert.equal(inst.status, 0, inst.stderr);
  assert.match(readFileSync(join(root, ".gitattributes"), "utf8"), /MISSES\.md merge=superskill/);
  git(root, "add", ".gitattributes");
  git(root, "commit", "-q", "-m", "attributes");
  const a = branchLogsAndFixesAMiss(root, dir, "fix-a", "Branch A found a bug.");
  const b = branchLogsAndFixesAMiss(root, dir, "fix-b", "Branch B found another bug.");
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.evalId, b.evalId);
  assert.equal(git(root, "merge", "-q", "--no-edit", "fix-a").status, 0);
  const second = git(root, "merge", "-q", "--no-edit", "fix-b");
  assert.equal(second.status, 0, second.stdout + second.stderr);
  const misses = parseMisses(readFileSync(join(dir, "MISSES.md"), "utf8"));
  for (const x of [a, b]) {
    const m = misses.find((y) => y.id === x.id);
    assert.ok(m, `${x.id} survived the merge`);
    assert.equal(m.eval, x.evalId);
    assert.equal(guardProblem(dir, m.eval), null, `${x.evalId} names an eval that exists`);
  }
  assert.equal(new Set(misses.map((m) => m.id)).size, misses.length, "no id twice");
});

test("without the driver the same two branches conflict (why the driver ships)", () => {
  const { root, dir } = repoWithSkill();
  branchLogsAndFixesAMiss(root, dir, "fix-a", "Branch A found a bug.");
  branchLogsAndFixesAMiss(root, dir, "fix-b", "Branch B found another bug.");
  assert.equal(git(root, "merge", "-q", "--no-edit", "fix-a").status, 0);
  assert.notEqual(git(root, "merge", "-q", "--no-edit", "fix-b").status, 0);
});

test("merge-driver --install is idempotent", () => {
  const { root } = repoWithSkill();
  run(root, "merge-driver", "--install");
  run(root, "merge-driver", "--install");
  const lines = readFileSync(join(root, ".gitattributes"), "utf8").split("\n").filter((l) => /merge=superskill/.test(l));
  assert.equal(lines.length, 2);
  assert.match(git(root, "config", "--get", "merge.superskill.driver").stdout, /merge-driver %O %A %B %P/);
});

// ContinentalWorks/supersuit-dev#6570: a hand-written `## m7 - 2026-11-25` heading (no status) is
// not parsed as a miss, so the old m<max+1> counted from zero and handed out m1 a second time. A new
// id must never repeat any `## m...` heading already in the file, parsed or not.
test("superskill miss never reuses the id of a heading written without a status (supersuit-dev#6570)", () => {
  const dir = copySkill("valid-basic");
  writeFileSync(join(dir, "MISSES.md"), "# Misses\n\n## m1 - 2026-11-25\n- What happened: an old story\n\n## m7 - 2026-11-25\n- What happened: another\n");
  const r = run(dir, "miss", dir, "It did the wrong thing.");
  assert.equal(r.status, 0, r.stderr);
  const id = (r.stdout.match(/^(\S+) logged/) || [])[1];
  const heads = [...readFileSync(join(dir, "MISSES.md"), "utf8").matchAll(/^##\s+(m[\w-]+)/gm)].map((x) => x[1]);
  assert.equal(heads.filter((h) => h === id).length, 1, `${id} appears more than once: ${heads.join(", ")}`);
  assert.match(id, NEW_MISS);
});
