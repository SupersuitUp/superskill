// Merge-safe ids (superskill#3). A miss id was m<max+1> and an eval id the next free number, both
// read from the file as one branch saw it, so two branches from one base took the same id and
// conflicted on MISSES.md and evals/evals.json. A new id is <prefix>-<YYYYMMDD>-<6 random hex>:
// two writers on two branches cannot pick the same one, and the date keeps it readable. Old ids
// (m1, 9, s1, a named case) stay valid everywhere an id is read.
import { randomBytes } from "node:crypto";

/** `<prefix>-<YYYYMMDD>-<6 hex>` not already in `taken`. `date` is YYYY-MM-DD. */
export function mintId(prefix, date, taken = new Set()) {
  const day = String(date).replace(/-/g, "");
  if (!/^\d{8}$/.test(day)) throw new Error(`mintId needs a YYYY-MM-DD date, got ${date}`);
  for (;;) {
    const id = `${prefix}-${day}-${randomBytes(3).toString("hex")}`;
    if (!taken.has(id)) return id;
  }
}
