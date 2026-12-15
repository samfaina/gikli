import { test } from "node:test";
import assert from "node:assert/strict";
import { generation, originOf } from "./follow-ups.mjs";

const bodies = (map) => (n) => {
  if (!(n in map)) throw new Error(`no issue #${n}`);
  return map[n];
};

test("an issue with no origin line is generation 0", () => {
  assert.equal(generation(10, bodies({ 10: "## What to do\nSomething." })), 0);
});

test("each origin line back to an issue without one counts as a generation", () => {
  const read = bodies({
    30: "Found while implementing #20.\n\n## What to do",
    20: "Found while implementing #10.",
    10: "A spec.",
  });
  assert.equal(generation(30, read), 2);
});

test("an origin line written by another path counts as well", () => {
  const read = bodies({
    423: "## Parent\n\n#198\n\n## What is wrong\n\nFound in the visual review of #269 (it was there before that change).",
    269: "Found in the visual review of #203.",
    203: "A spec.",
  });
  assert.equal(generation(423, read), 2);
});

test("the origin is the first issue the origin line names", () => {
  assert.deepEqual(originOf("Found while shipping #227 (PR #231)"), { from: 227 });
});

test("an origin line that names no issue ends the chain one generation down", () => {
  assert.equal(generation(5, bodies({ 5: "Found while working on samfaina/some-branch." })), 1);
});

test("a chain that loops back ends instead of running forever", () => {
  const read = bodies({ 1: "Found while implementing #2.", 2: "Found while implementing #1." });
  assert.equal(generation(1, read), 2);
});

test("a mention of an origin inside a sentence is not an origin line", () => {
  assert.equal(originOf("This was not Found while implementing #4, it was reported."), null);
});
