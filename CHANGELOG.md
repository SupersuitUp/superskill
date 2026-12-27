# Changelog

## 0.12.6

- **An eval run links its skill on Windows too.** The run folder asked for a plain folder link, which Windows refuses
  without administrator rights or developer mode, so the run stopped. It asks for a junction now. No other system changes.

## 0.12.5

- **An entry is dated by the day where the person is** (#7). `miss`, `eval` and `import` took the UTC
  day, so an evening entry west of UTC was dated the next day, in the entry and in its id.

## 0.12.4

- **`superskill fix` refuses a test name the file does not hold** (#6). Any template literal with a
  `${...}` in the test file could stand for the name, so a name nobody wrote passed. Now only a
  template literal passed first to `test(`, `it(` or `describe(`, with some words of its own, can match.

## 0.12.3

- **A line quoted in backticks is not an ask** (ContinentalWorks/supersuit-dev#8056). A sentence that
  named a tool's own output, such as `ASK THE OPERATOR`, was warned as a question with no
  recommendation. The same words outside backticks still are.

## 0.12.2

- **Every Codex eval run states its own limits** (hypercontext#26). The runner passed no sandbox and
  no approval setting, so a run took both from the operator's own Codex settings, and an automatic
  reviewer or an allow rule could let a command leave the sandbox. A case now runs with
  `--sandbox workspace-write` in its own run folder, a grader or trigger question with
  `--sandbox read-only`, and all of them with approvals off and `--ignore-rules`.

## 0.12.1

- **Miss and eval ids are merge-safe, and a merge driver keeps both sides' entries** (superskill#3, ContinentalWorks/supersuit-dev#6570).
  An id was the next number after the highest in the file, so two branches from one base that each
  logged a miss on one skill took the same `m14` and the same eval `9`, and conflicted on
  `MISSES.md` and `evals/evals.json`. `superskill miss` and `miss import` now write
  `m-<YYYYMMDD>-<6 hex>`, and the new `superskill eval add` writes a case under
  `e-<YYYYMMDD>-<6 hex>` (or a named `--id`, refused when taken) and prints the id for
  `fix --eval`. Old ids (`m1`, `9`) read everywhere. Distinct ids still append at the same end of
  the file, so `superskill merge-driver --install` adds `.gitattributes` lines and sets a git merge
  driver that merges those two files entry by entry: both sides' new entries are kept, two old
  `m<N>` that collide keep ours and rename theirs, and only one entry changed two ways stops for a
  person. `nextMissId` stays exported for callers that pinned it; superskill no longer writes it.

  This also ends a reused id in a file whose older headings were written by hand with no status
  (`## m7 - 2026-11-25`): the old counter could not see those headings and started again at `m1`.

## 0.12.0

- **`metadata.requires` takes a `harness` kind** (Supersuit, 2026-12-01). A skill that works in only
  some harnesses names each one, `harness:claude-code`, `harness:codex` or `harness:qwen-code`, and the
  harness's own check at the skill's start stops it with a plain sentence in any other. Several tokens
  mean any one of them. A `harness` token with `?` fails, because a harness is never optional; another
  value fails with the shape to write. A skill with no `harness` token runs in any harness, as before.

- **`metadata-requires` checks each known kind's value** (SupersuitUp/hypercontext#10). The doctor
  checked only that a token was `kind:value`, so `skill:abu` (no namespace), `key:elevenlabs` or
  `brand:world` passed, while Supersuit's reader refuses the whole `requires` line on any of them. A
  malformed value of a known kind now fails, named, with the shape to write: `skill:<namespace>:<name>`,
  `brand:universe`, `key:NAME` in upper snake case, a `tool` with no spaces, a lowercase `narrator`,
  an `app` as named in Applications, a `python` import name. An unknown kind still only warns.
- **`superskill miss` takes its texts from files: `--text-file`, `--expected-file`, `--quote-file`**
  (superskill#4). In a worktree-isolated Claude Code session the harness guard can refuse
  `superskill miss <skill> "<text>"` by the words in the text, and a miss usually describes a
  command, so there was no way to log it. Each file is read and trimmed; a text given both inline
  and by file, a missing file or an empty one is a usage error (exit 2) and nothing is logged.
- **The Stop hook no longer counts a refused tool call as a failure** (superskill#1). `lastTurnRuns`
  counted every `is_error` tool result, so a PreToolUse hook's deny, a permission rule's refusal or
  the person declining a call made a run look like it had failed, while Supersuit's ledger records
  the same event as `tool_refused` and never counts it against one-shot. A result whose text starts
  `PreToolUse:<Tool> hook error:`, `Permission for/to use ... was/has been denied`, `The user doesn't
  want to proceed with this tool use` or `Denied by user` is now a refusal, not a failure.
- **`description-has-trigger` reads "Use for", "Use whenever" and "Use this" as a trigger clause**
  (superskill#2). A description ending "Use for fixing X" warned that it never said when to use
  the skill, though Supersuit's own description parser reads "Use for" as a trigger and five shipped
  Supersuit skills use it.
- **`asks-with-recommendation` no longer flags "ask the owner to <verb>"** (superskill#5, reported by
  @mitrakehoe). "If the sign-in has expired, ask the owner to sign in, then continue" requests an
  action and offers no choice, so there is nothing to recommend. It is still an ask when the verb is
  choose, pick, select or decide, when the rest of the line says which or whether, or when the line
  ends in a question: "ask the owner which account to use" and "ask the user to choose a folder"
  still warn.
## 0.11.1 (2026-11-24)

- **`asks-with-recommendation` reads "confirm with" and "check with" as an ask only when a person
  follows** (the user, the person, the operator, the owner, a human, them). "Confirm with browser
  snippet 5" is a step that verifies something, not a question to a person, and no longer warns.
  "Check with the person which template to use" still does.
- **A `test:<path>#<name>` guard is matched against the test file's code, never its comments or
  import lines** (supersuit-dev#4002). A title built at run time, a template literal in a loop,
  is accepted by its run-time name, each `${...}` read as any text, and by a literal part of it.
  `superskill fix` refuses a name found only in a comment or an import line, and the refusal says
  what to pass. A miss closed that way before this version warns in `fixed-miss-has-eval` instead
  of failing.
- **A numbered step heading counts as a step** (supersuit-dev#3907). `metadata-reads-writes`
  stripped a heading mark or a list number, never both, so `## 3. What this skill writes back`
  was read as no step and the skill failed. Both are stripped now; a title that appears later in
  the line is still not a step.
- **A sample Windows path is not a machine path** (supersuit-dev#3925). `no-absolute-paths` let
  `/Users/...` through on a Mac but counted any `C:\U...` on Windows, so a comment showing
  `C:\Users\<you>\...` failed the whole skill. A Windows user folder now counts only when a real
  name follows it, as on a Mac; another folder on a drive (`C:\Program Files`) still counts.

## 0.11.0 (2026-11-17)

**A skill names what it reads before it acts and what it writes back, and its body does both.**

- **`metadata.reads` and `metadata.writes` are renamed `metadata.reads_before_acting` and
  `metadata.writes_back`.** The names say when and why: read before acting, so no run has amnesia
  about the person it serves; write back, so the work compounds. The old names are deprecated
  aliases for this one version: the checker reads either, prefers the new name, and warns on the
  old one (and warns that the old one is ignored when both are set). The next version drops them.
- **Both take entries.** Each entry names `root` (`operator` or `company`), `file`, and `facts`, a
  non-empty list of the exact facts the skill needs from that file. The 0.8 kinds string is still
  read and not checked against the body.
- **A new level 1 rule, `metadata-reads-writes`.** An entry with no root, a root other than
  `operator` or `company`, no file, or no facts fails; so does a fact that only restates the file.
  The body must carry a "What this skill reads first" step naming every read file and a "What
  this skill writes back" step naming every written file, because a harness strips the
  frontmatter before the model reads the skill. Each failure names what is missing. A body step
  with no matching metadata warns. A step counts only when its title starts a heading, a list item
  or a bold lead-in, so a skill that mentions the titles in prose is not read as having the steps.
- **`metadata-string-map` accepts a list** for `reads_before_acting` and `writes_back` (and the
  old names); every other value stays a string.

## 0.10.2 (2026-11-14)

- **`name-reserved-words` is a warning, not a failure.** Claude Code and Codex load a skill whose
  name holds `claude` or `anthropic` (Anthropic's own plugins ship `claude-md-improver`); only an
  upload to claude.ai or the Claude API refuses it. The warning says so, and the skill keeps its level.

## 0.10.1 (2026-11-11)

- **The ledger is read under `FREEDOM_HOME` when it is set**, the same home Freedom writes it to,
  so a sandboxed run never reads the operator's real `~/.freedom/ledger`.

## 0.10.0 (2026-11-11)

**A skill can say what it needs to run.**

- **`metadata.requires`.** One comma-separated string of `kind:value` tokens, beside `reads` and
  `writes`: `tool`, `app`, `python`, `key`, `skill`, `brand`, `narrator`, with a trailing `?` for a
  need the skill can run without. A harness checks it at the skill's start, by looking at the
  disk, and offers the fix for each missing need.
- **A new level 1 rule, `metadata-requires`.** A token that is not `kind:value` fails, named; an
  unknown kind warns, so a new kind never drops a skill a level.
- **A fixed miss can be guarded by a test in the skill's repo** (shipped on main after 0.9.0,
  first released here): `Eval: test:<path>#<test name>` passes when that file holds that test.

## 0.9.0 (2026-10-29)

**A skill spends a person's attention only on what is theirs to decide.**

- **A needless question breaks one-shot.** A run that stopped to ask something the skill could
  have decided (a default its own rules or files already settle, a name that follows a pattern,
  a choice with a conventional answer) is not one-shot, even when the person picked the option
  offered. Writers record it as an intervention of kind `needless_question`; the real-run count
  and `miss import` treat it like a correction. Whether a question was needless is the retro's
  judgment, never inferred by the doctor. The retro's "When" now includes it.
- **Two new level 1 rules, both warnings in 0.9.0, so they never drop a skill a level.**
  `asks-with-recommendation` flags an instruction in `SKILL.md` or a step file to ask the person
  (`AskUserQuestion`, "ask the user", "confirm with", "check with") whose paragraph names no
  recommendation. `no-self-menu` flags an instruction that offers a choice about the skill's own
  running ("would you like me to continue", "what would you like to do next", "which mode"); a
  line that forbids the menu is not counted. Both skip code fences and `superskill-ignore` lines.

## 0.8.1 (2026-10-25)

- **It is called the superskill essence**, and the spec now says why a well-made superskill makes
  it easy to extract: its rules are the rigor, its `reads`/`writes` name the slots, and its miss
  log and real-run record are where it came from. Prose only; no rule changed.

## 0.8.0 (2026-10-25)

- **The essence: the part of a skill meant to be shared.** `ESSENCE.md` beside `SKILL.md` carries
  the outcome, the rigor worth inheriting, the private slots, a rebuild interview and where it came
  from, so another person's agent can rebuild the skill around their life without the original
  file. New rule `essence-shape` (info / warn, never fails) checks the five parts. Skills may also
  declare `metadata.reads` and `metadata.writes` as hypercontext record kinds.

## 0.7.1 (2026-10-22)

- **`superskill hook` no longer mistakes the harness for the person.** A background task finishing
  (`<task-notification>`), a system notice or another session's message reaches the hook like a
  typed message. It ended the turn, so a Stop after it missed the skill's failures, and its words
  ("fix", "broken") could read as a correction. Both now skip it. Found the same day in Freedom's
  run ledger, where the same notices were counted as the person stepping into a run.

## 0.7.0 (2026-10-22)

**A superskill judges its own runs.** After a run that did not go cleanly, the agent judges what
the skill got wrong and routes the fix by ownership: the owner fixes it at the source, with a
regression eval, bumps the version and releases it; anyone else suggests it to the owner. No rule
fails a skill over this; it is the habit the misses rules score.

- **`superskill retro <skill>`**: who owns the skill (a local folder or a remote-less repo is the
  person's own; a GitHub repo is theirs when gh says they can push; an installed plugin copy is
  traced to its `plugin.json` repository and is never the place to edit) and the steps for each
  side. Exit 0 when you own it.
- **`superskill hook install`**: a Stop hook and a UserPromptSubmit hook for Claude Code that nudge
  the agent once per run, after tool failures or a message that reads like a correction.
- **`src/retro.mjs`**: the rule as pure functions with no imports (`retroReasons`, `decideOwner`,
  `retroContext`), so a harness can vendor it byte for byte. Freedom does.
- SPEC: the clause "Judges its own runs" and a section, The retro. The snippet teaches it.

## 0.6.1 (2026-10-06)

- **`real-runs` reading Freedom's ledger live no longer counts a rescued run as one-shot.** Freedom
  derives `succeeded_with_rescues` from the operator's turns during a run even when nobody
  classified them, so those records carry no intervention, and 0.6.0 read them as clean. Measured
  on a real ledger the same day: a skill showed 54 of 54 one-shot that way. The exported
  `superskill-real-runs/1` file was already right; only the live fallback was affected.

## 0.6.0 (2026-10-06)

**A skill's embodiment is what it has absorbed, not one run of it.** 0.5.0 made a golden from a
real run the top-level requirement. Its first real test reversed it: nine harvested candidates,
each a real accepted run, and none was the standard the skill should be held to. The tests and
fixes a skill has absorbed are. **Breaking for anyone at superskill today:** the top level now
needs a real-run record and a 0.6.0 `--run` (one that records its `skill_sha` and the triggers).

- **Superskill is now** every miss closed with a regression eval (`misses-closed`, which replaces
  `no-stale-open-miss`: an open miss fails however recent it is), and `evals-pass`: the last
  `--run` was against the current `SKILL.md`, the suite passed (default 90% of runs), every fixed
  miss's regression eval passed every run, and the trigger evals were right (default 90%).
  `run-evidence` and `run-fresh` stand.
- **`real-runs`:** a real-run record where one model+harness pair, alone, has at least 5 real runs
  at 80% one-shot (no correction). Every pair is reported; pairs are never pooled, and a pair that
  says `unknown` never counts. The record is a harness-neutral file, `superskill-real-runs/1`, read
  from `--real-runs <dir>` / `SUPERSKILL_REAL_RUNS`, then `evals/real-runs.json`, then Freedom's
  skill ledger live. It replaces `real-use`.
- **Configurable bar:** `--min-real-runs`, `--min-one-shot`, `--min-pass-rate`,
  `--min-trigger-rate` (and `SUPERSKILL_MIN_*`). Never frontmatter: a skill cannot lower its own bar.
- **Goldens are optional evidence.** `golden-approved` never fails. A golden is an eval graded on
  `goldens/<id>/expectations.json`, a checklist of expected behavior (grade outcomes, not paths);
  `output.md` is the reference that proves the task solvable. Provenance rules still say which
  goldens are real runs.
- **`doctor --run` runs the trigger evals** (did the harness load the skill exactly when it
  should) and writes `skill_sha` and `triggers` into `latest.json`.
- **`history-in-skill` (warn, level skill):** a dated incident story in `SKILL.md` ("Earned
  2026-09-08", "(Gary, 2026-09-16: ...)", "on 2026-09-13 a session ...") belongs in `MISSES.md`,
  which now holds a story's full entry: id, date, what happened, fix, eval, optional `Quote:`, with
  indented continuation lines. Tuned on Freedom's 103 shipped skills. Still no line-count rule.
- `superskill miss` takes `--quote` and `--date`.
- Tests: 17 new; each guard broken on purpose and seen red (a stale-sha pass counting, pooled pairs
  counting, an unknown pair counting, an open miss passing, a half-passing regression eval passing,
  examples and provenance stamps flagged as history).

## 0.5.0 (2026-10-06)

**Superskill needs a golden from a real run.** Before, any golden a person approved counted, so a
skill could reach the top level on examples its author invented. (Gary Sheng, on five invented
goldens written to lift Freedom's flagship skills: *"I'm just concerned about hallucination that
we're accepting just to get higher doctor ratings."*) **Breaking for anyone at superskill today:**
an approved golden without the new `PROVENANCE.json` no longer counts, and the doctor says which
golden and why.

- `goldens/<id>/PROVENANCE.json`: `source` (`real-run`, `synthetic`, `synthetic-reconstruction`),
  the `run` it came from (session, commit or ledger id), and who `accepted` the output when it ran,
  and when. Only `real-run` with all of that counts for `golden-approved`. An anonymized twin of a
  private golden counts with `derived_from` and the anonymizer's `ANONYMIZED.json` receipt.
- **Private goldens.** `--private-goldens <dir>` (or `SUPERSKILL_PRIVATE_GOLDENS`) on `doctor`,
  `approve` and `doctor --run` also reads `<dir>/<skill-name>/<id>/`, for real runs too personal
  to ship with the skill. `approve` writes the approval beside the golden it found.
- `init --from-session` writes a `real-run` provenance with `accepted` left empty, so the golden
  counts only once someone records who accepted it.
- **`evals-real` (tested):** a `superskill init` `REPLACE:` placeholder, or the same prompt or
  trigger query twice, is not a case. Measured in Freedom on 2026-10-05: the init scaffold copied up
  to 3 evals and 10 triggers scored `tested` while testing nothing.
- **`doctor --run` is never recorded as a real use.** Every harness spawns its child with
  `FREEDOM_SKILL_LEDGER=off` and `SUPERSKILL_SANDBOX=1`. Measured 2026-10-05: three sandbox runs
  landed in Freedom's skill ledger as perfect one-shot runs of a skill nobody had used.
- **`real-use` (info):** where the run ledger records what the person's next message made of each
  run, the doctor prints how many of the last 30 days' judged runs they accepted, beside the level.
- `miss import --freedom-ledger` skips sandbox records, matches `freedom:<skill>` records, and
  points a correction's "Should have" at the person's next message (session and time, never text).
  It reads `FREEDOM_SKILL_LEDGER_HOME` when Freedom's ledger was re-pointed.
- Tests: 11 new; each guard broken on purpose and seen red (invented golden reaching superskill,
  placeholders counting, duplicate prompts counting, a sandbox run becoming a miss, a twin with no
  receipt counting, the ledger off switch missing from the run env, codex spawned without it).

## 0.4.0 (2026-09-29)

**Approve from your phone.** `superskill approve` worked only at an interactive terminal, so an
operator who reviews on a phone had to find a laptop to say yes. (Gary Sheng: *"The best way for
me to approve it is to click yes, approve, not you telling me to go to my terminal. I'm normally
mobile first."*) Away from a terminal it now accepts `--approved-by "<the person>"` and
`--via "<where they said yes>"`, after that person approved with a tap on a board or a review page.
Both are required and both are recorded (`via` on the approval), so an approval an agent relayed is
always distinguishable from one typed at a terminal, and an agent still cannot approve with no
named person and no channel. A rationale is required either way.

- Tests: refused with no name, refused with a name and no channel, refused with no rationale;
  recorded with person, channel and basis. The channel requirement was mutated out and went red.

## 0.3.1 (2026-09-29)

The 0.3.0 changes below, released. The v0.3.0 tag's publish refused on a red test (SPEC.md still
named 0.2.2), so nothing was published under 0.3.0.

## 0.3.0 (2026-09-29, not published)

**A golden's approval says why, and what it rests on.** Before, an approval recorded who and when,
with an optional note, so "a person approved it" read the same whether they liked it or it had
landed a client. (Gary Sheng, on essays he and his co-founder had approved: *"golden approval also
needs to carry rationale and weight. Right now the approval is based on Wilson and Gary being happy,
not proven results of landing clients."*)

- `superskill approve` now requires a rationale and asks for a basis: `judgment` (you read it and it
  is right, the default) or `outcome` (it produced a result someone can check; `--evidence` is
  required). New flags `--rationale` (`--note` still works), `--basis`, `--evidence`.
- Approvals accumulate in `APPROVAL.json` under `approvals`, so two people approving, and a later
  outcome, are all kept. The newest is mirrored at the top level for older readers; a pre-0.3.0 file
  reads as one judgment approval.
- `doctor` reports each golden's weight (`g1: 2 judgment, 1 outcome`) and says plainly when every
  approval is judgment only. Informational: the level still needs one approved golden, since many
  skills have no measurable outcome.
- Tests: rationale and evidence refusals, legacy normalization, accumulation, and the doctor's
  judgment-only finding appearing and clearing. Both new guards were mutated and went red.

## 0.2.2 (2026-09-29)

- An inline flow map (`scope: { form: essay, audience: builders, purpose: persuade }`, `check: {
  station: every segment carries a label }`) now reads as an object instead of the whole `{ ...
  }` coming back as a string. Nested inline maps and inline lists inside inline maps work too
  (`speech: { uses: [a, b], never: [c] }`).
- An inline flow list followed by a same-line comment (`conditions: [r1, r2, r3]   # 5 to 10
  ids`) now reads as a list. Before this, the inline-list check required the raw value to END in
  `]`, and a trailing comment broke that, so the whole line came back as a string.
- Both are read by a quote-aware character scanner rather than a naive split, so a comma,
  bracket, brace or hash inside a quoted value inside a flow collection stays text
  (`{ note: "a, b] } # c" }`). Malformed flow syntax (unbalanced brackets) still never throws: it
  falls back to the raw string, same as an unrecognized value always has.
- A block list item that is itself a bare inline flow map or list (`- { station: fine, severity:
  fail }`, `- [a, b]`) now reads as an object or a list. Before this, the KEY regex that decides
  whether `- key: value` opens a block submap matched on the first colon inside the braces
  (reading `"{ station"` as the key), so the item came back as `{ "{ station": "fine, severity:
  fail }" }`. `- key: { ... }` still opens a block submap as before.

## 0.2.1 (2026-09-28)

- An unquoted value that is only a comment now reads as empty, which is what YAML means. Before
  this, `source: # TODO` came back as the string "# TODO" and a list item written as `- # none
  yet` came back as "# none yet", so a downstream linter counted a comment placeholder as a
  filled-in field and passed specs it should have failed. A comment-only value followed by a
  more-indented block still opens that nested map or list, exactly as it did with no comment.
  Quoted values are untouched: `key: "# literal"` still reads as "# literal".

## 0.2.0 (2026-09-28)

- The frontmatter reader reads nesting: maps inside maps, lists of maps, lists inside maps, and
  block scalars at any depth. Until now it stopped at one level and silently ignored anything
  deeper, so a list of maps came back empty. Values still stay strings, and no skill in two real
  corpora (295 skills) changed level. It is exported as `parseYamlSubset` so other standards in
  this family (hyperspecification first) read their files with this one reader instead of a
  second copy.
- `metadata-string-map` now names a metadata value that is itself a map; before, the reader
  dropped it and the rule never saw it.

## 0.1.0 (2026-09-28)

- `reference-says-when`: a link from SKILL.md to an instruction file must say when to read it. Long-skill fixes now point at step files (`steps/<step>.md`).

- Length is not a defect. The 500-line `body-lines` failure and the `body-tokens` warning are replaced by `body-size` (info), `rules-above-the-fold`, `navigable` and `no-repeated-paragraphs`, which check what goes wrong in a long skill rather than its length.

First release of the standard ([SPEC.md](SPEC.md) v0.1.0) and its checker.

- `doctor`: scores a skill, a folder of skills, or a plugin as skill / tested / superskill, with
  the to-do list for the next level. `--level`, `--json`, `--changed`, `--base`,
  `--baseline-json`.
- `doctor --run`: runs evals with and without the skill through Claude Code or Codex and writes
  `evals/results/latest.json`. Prints an estimate and asks before spending calls.
- `init` (with `--from-session`), `miss`, `fix`, `approve`, `miss import --freedom-ledger`.
- `collection`: listing budget, cut-off descriptions, overlapping skills, the plugin line.
- `snippet`: agent-instructions block.
