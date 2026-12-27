// An entry is dated by the day where the person is (#7).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const at = (TZ, iso) => spawnSync(process.execPath, ["--input-type=module", "-e",
  `import { today } from ${JSON.stringify(new URL("../src/commands/common.mjs", import.meta.url).href)}; console.log(today(new Date(${JSON.stringify(iso)})));`],
{ encoding: "utf8", env: { ...process.env, TZ } }).stdout.trim();

test("an evening west of UTC and a morning east of it each keep their own day", () => {
  assert.equal(at("America/Chicago", "2026-12-26T00:30:00Z"), "2026-12-25");
  assert.equal(at("Asia/Tokyo", "2026-12-25T23:30:00Z"), "2026-12-26");
  assert.equal(at("UTC", "2026-01-02T12:00:00Z"), "2026-01-02");
});
