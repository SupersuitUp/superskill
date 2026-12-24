// Codex headless. With the skill: .agents/skills/<name> symlinked into the run folder.
// Without: no skill in the folder. (A copy installed at user level can still load; Codex
// has no switch to disable skills, so keep the skill out of ~/.agents/skills when proving it.)
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { prepareWorkspace } from "./workspace.mjs";
import { sandboxEnv } from "./env.mjs";

export const name = "codex";

/**
 * The limits every eval run states for itself, so the operator's own Codex settings and `.rules`
 * files cannot widen them (hypercontext#26). A case may write its run folder and nothing else; a
 * grader or trigger question only reads.
 */
export const limits = (sandbox) => ["--sandbox", sandbox, "--ignore-rules", "-c", 'approval_policy="never"', "-c", 'approvals_reviewer="user"'];

function call(prompt, cwd, model, sandbox) {
  const out = join(cwd, ".superskill-last-message.txt");
  const args = ["exec", ...limits(sandbox), "--skip-git-repo-check", "-C", cwd, "-o", out];
  if (model) args.push("-m", model);
  args.push(prompt);
  const t0 = Date.now();
  const r = spawnSync("codex", args, { cwd, env: sandboxEnv(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  if (r.error) throw Object.assign(new Error(`codex failed to start: ${r.error.message}`), { code: "SUPERSKILL" });
  const output = existsSync(out) ? readFileSync(out, "utf8") : r.stdout;
  const tok = (r.stderr + r.stdout).match(/tokens used[:\s]+([\d,]+)/i);
  return { output, ms: Date.now() - t0, tokens: tok ? Number(tok[1].replace(/,/g, "")) : null, model: model || null, failed: r.status !== 0 };
}

export function runCase({ skillDir, skillName, prompt, files, withSkill, model }) {
  const cwd = prepareWorkspace({ skillDir, skillName, files, linkAt: withSkill ? ".agents/skills" : null });
  return { ...call(prompt, cwd, model, "workspace-write"), cwd };
}

export function ask(prompt, { model } = {}) {
  const cwd = prepareWorkspace({ skillDir: null, skillName: null });
  return call(prompt, cwd, model, "read-only").output;
}

/**
 * Did Codex load the skill for this query? Codex reads a skill's SKILL.md when it uses it, so the
 * JSON event stream mentioning <name>/SKILL.md is a load.
 */
export function triggerCase({ skillDir, skillName, query, model }) {
  const cwd = prepareWorkspace({ skillDir, skillName, linkAt: ".agents/skills" });
  const args = ["exec", "--json", ...limits("read-only"), "--skip-git-repo-check", "-C", cwd];
  if (model) args.push("-m", model);
  args.push(query);
  const r = spawnSync("codex", args, { cwd, env: sandboxEnv(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  if (r.error) throw Object.assign(new Error(`codex failed to start: ${r.error.message}`), { code: "SUPERSKILL" });
  return { triggered: String(r.stdout).includes(`${skillName}/SKILL.md`), failed: r.status !== 0 && !r.stdout, cwd };
}
