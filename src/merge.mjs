// Three-way merge of MISSES.md and evals/evals.json by entry, not by line (superskill#3). Two
// branches from one base that each log a miss append at the same end of the same file, so git's
// line merge conflicts even when the ids differ. Here each entry (a miss by its id, an eval case by
// its id, any other `## ` section by its heading) merges on its own: an entry only one side changed
// takes that side, an entry both sides added is kept from both, and only one entry changed two
// different ways is a conflict. `superskill merge-driver` runs this as a git merge driver.
import { MISS_ID } from "./misses.mjs";
import { mintId } from "./ids.mjs";

const HEAD = new RegExp(`^##\\s+(${MISS_ID})\\s*[·|\\-–]\\s*(\\d{4}-\\d{2}-\\d{2})\\s*[·|\\-–]`, "i");
const trimEnd = (lines) => { const l = [...lines]; while (l.length && !l[l.length - 1].trim()) l.pop(); return l; };
const norm = (v) => (v === undefined ? undefined : Array.isArray(v) ? trimEnd(v).join("\n") : JSON.stringify(v));

/** One entry's three versions to one result: { value } (undefined value = removed) or { conflict }. */
function pick(b, o, t) {
  const [nb, no, nt] = [norm(b), norm(o), norm(t)];
  if (no === nt) return { value: o };
  if (no === nb) return { value: t };
  if (nt === nb) return { value: o };
  return { conflict: true };
}

/**
 * Merge keyed entries. `entries(x)` is an ordered [[key, value]] list for each side. `both(key, o, t, b)`
 * settles an entry both sides changed differently: it returns { values: [...] } (kept in order,
 * each [key, value]) or null for a conflict.
 */
function mergeEntries(B, O, T, both) {
  const mb = new Map(B), mo = new Map(O), mt = new Map(T);
  const out = [];
  const conflicts = [];
  const extra = new Map(); // theirs-only additions, placed after their predecessor
  const keys = [...new Set([...O.map(([k]) => k), ...T.map(([k]) => k), ...B.map(([k]) => k)])];
  const decided = new Map();
  for (const k of keys) {
    const r = pick(mb.get(k), mo.get(k), mt.get(k));
    if (!r.conflict) { decided.set(k, r.value === undefined ? [] : [[k, r.value]]); continue; }
    const s = both(k, mo.get(k), mt.get(k), mb.get(k));
    if (!s) { conflicts.push(k); continue; }
    decided.set(k, s.values);
  }
  for (const [k] of O) out.push(...(decided.get(k) || []));
  // Theirs' entries that ours does not have go after the nearest earlier theirs entry already placed.
  let prev = null;
  for (const [k] of T) {
    if (mo.has(k)) { prev = k; continue; }
    const vals = decided.get(k) || [];
    if (!vals.length) continue;
    let at = prev === null ? -1 : out.findLastIndex(([x]) => x === prev || (extra.get(prev) || []).includes(x));
    // after ours' own new entries at that spot, so ours' additions come first, then theirs'
    while (at + 1 < out.length && !mt.has(out[at + 1][0]) && !mb.has(out[at + 1][0])) at++;
    out.splice(at + 1, 0, ...vals);
    extra.set(k, vals.map(([x]) => x));
    prev = k;
  }
  return { out, conflicts };
}

function splitMisses(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const pre = [];
  const secs = [];
  const seen = new Map();
  for (const line of lines) {
    if (/^##\s/.test(line)) {
      const h = line.match(HEAD);
      let key = h ? `miss:${h[1].toLowerCase()}` : `h:${line.trim()}`;
      const n = (seen.get(key) || 0) + 1;
      seen.set(key, n);
      if (n > 1) key = `${key}#${n}`;
      secs.push([key, [line]]);
    } else if (secs.length) secs[secs.length - 1][1].push(line);
    else pre.push(line);
  }
  return { pre, secs };
}

/**
 * Merge three versions of a MISSES.md. Returns { text, conflict, why }.
 * Both sides adding the same miss id with different entries (two writers of the old m<N> ids) keeps
 * ours under that id and renames theirs to a new merge-safe id: nothing in the files points at a miss
 * id. Both sides adding lines to the same other section (a `## History` list) keeps every line.
 */
export function mergeMissesText(base, ours, theirs) {
  const B = splitMisses(base), O = splitMisses(ours), T = splitMisses(theirs);
  const pre = pick(B.pre, O.pre, T.pre);
  if (pre.conflict) return { conflict: true, why: "the text above the first entry changed on both sides" };
  const taken = new Set([...O.secs, ...T.secs, ...B.secs].map(([k]) => k.replace(/^miss:/, "")));
  const both = (k, o, t, b) => {
    if (!o || !t) return null;
    if (k.startsWith("miss:")) {
      if (b) return null; // one miss changed two ways: a person decides
      const date = (t[0].match(HEAD) || [])[2];
      const id = mintId("m", date, taken);
      taken.add(id);
      const renamed = [t[0].replace(HEAD, (m, oldId) => m.replace(oldId, id)), ...t.slice(1)];
      return { values: [[k, o], [`miss:${id}`, renamed]] };
    }
    const have = new Set([...o, ...(b || [])].map((l) => l.trim()).filter(Boolean));
    const add = t.filter((l) => l.trim() && !have.has(l.trim()));
    const body = trimEnd(o);
    return { values: [[k, [...body, ...add, ...o.slice(body.length)]]] };
  };
  const { out, conflicts } = mergeEntries(B.secs, O.secs, T.secs, both);
  if (conflicts.length) return { conflict: true, why: `changed differently on both sides: ${conflicts.map((k) => k.replace(/^(miss|h):/, "")).join(", ")}` };
  const lines = [...pre.value];
  for (const [, sec] of out) {
    if (lines.length && lines[lines.length - 1].trim()) lines.push("");
    lines.push(...sec);
  }
  return { conflict: false, text: trimEnd(lines).join("\n") + "\n" };
}

/**
 * Merge three versions of an evals/evals.json by case id. Returns { text, conflict, why }. Both
 * sides adding one id with different cases is a conflict: a miss's `- Eval:` line may name that id,
 * and only a person can say which case it meant. Ids minted by superskill 0.12.0 never collide.
 */
export function mergeEvalsText(base, ours, theirs) {
  let b, o, t;
  try { [b, o, t] = [base, ours, theirs].map((x) => (String(x ?? "").trim() ? JSON.parse(x) : { evals: [] })); }
  catch (e) { return { conflict: true, why: `a side is not valid JSON: ${e.message}` }; }
  const listOf = (d) => (Array.isArray(d) ? d : Array.isArray(d?.evals) ? d.evals : null);
  if (![b, o, t].every(listOf)) return { conflict: true, why: "a side has no evals array" };
  const entries = (d) => listOf(d).map((c, i) => [String(c?.id ?? `#${i + 1}`), c]);
  const rest = (d) => (Array.isArray(d) ? null : Object.fromEntries(Object.entries(d).filter(([k]) => k !== "evals")));
  const top = pick(rest(b), rest(o), rest(t));
  if (top.conflict) return { conflict: true, why: "the fields beside evals changed on both sides" };
  const { out, conflicts } = mergeEntries(entries(b), entries(o), entries(t), () => null);
  if (conflicts.length) return { conflict: true, why: `eval id ${conflicts.join(", ")} changed or was added differently on both sides` };
  const cases = out.map(([, c]) => c);
  const doc = Array.isArray(o) ? cases : { ...top.value, evals: cases };
  const indent = (String(ours).match(/\n( +)\S/) || [, "  "])[1].length;
  return { conflict: false, text: JSON.stringify(doc, null, indent) + "\n" };
}

/** Ids that appear twice in a merged file: a clean line merge that still needs the entry merge. */
export function duplicateIds(kind, text) {
  let ids;
  if (kind === "misses") ids = splitMisses(text).secs.map(([k]) => k).filter((k) => k.startsWith("miss:"));
  else {
    try { const d = JSON.parse(text); ids = (Array.isArray(d) ? d : d.evals || []).map((c) => String(c?.id)); }
    catch { return ["(not valid JSON)"]; }
  }
  const seen = new Set(), dup = [];
  for (const k of ids) { const base = k.replace(/#\d+$/, ""); if (seen.has(base)) dup.push(base); seen.add(base); }
  return dup;
}
