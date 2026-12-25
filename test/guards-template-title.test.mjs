// #6: any template literal in the file counted as a test title, so `${a} ${b}` closed a miss with a test nobody wrote.
import { test } from "node:test";
import assert from "node:assert/strict";
import { namesTest } from "../src/guards.mjs";

test("a template that is not a test's title names no test", () => {
  assert.equal(namesTest("const k = `${a} ${b}`;", "zzz no such test anywhere"), false);
  assert.equal(namesTest("const k = `made ${n} files`;", "made 3 files"), false);
});

test("a title with no words of its own names no test", () => {
  assert.equal(namesTest("test(`${a} ${b}`, () => {});", "zzz no such test anywhere"), false);
});

test("a title built at run time still matches its run-time name", () => {
  for (const call of ["test(", "it(", "describe(", "test.only(", "t.test(\n  "])
    assert.equal(namesTest(`${call}\`reads \${n} rows\`, () => {});`, "reads 12 rows"), true, call);
});
