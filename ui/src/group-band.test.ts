// Tests of what the band of a group of changes says: how many files it has and how many the commit takes (#568).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { commentLine, groupCount } from "./group-band.ts";

describe("the count of a band", () => {
  it("says how many files the group has while all of them are ticked", () => {
    assert.deepEqual(groupCount(7, 7), { key: "changeCountMany", values: { count: "7" }, partly: false });
    assert.deepEqual(groupCount(1, 1), { key: "changeCountOne", values: {}, partly: false });
  });

  it("says the same while none is ticked, and in a group with no boxes", () => {
    assert.deepEqual(groupCount(7, 0), { key: "changeCountMany", values: { count: "7" }, partly: false });
    assert.deepEqual(groupCount(7, null), { key: "changeCountMany", values: { count: "7" }, partly: false });
  });

  it("says how many of them are ticked while only some are", () => {
    assert.deepEqual(groupCount(7, 5), { key: "groupTickedOfFiles", values: { ticked: "5", count: "7" }, partly: true });
    assert.deepEqual(groupCount(3, 1), { key: "groupTickedOfFiles", values: { ticked: "1", count: "3" }, partly: true });
  });

  it("says that an empty group has no files", () => {
    assert.deepEqual(groupCount(0, 0), { key: "groupNoFiles", values: {}, partly: false });
    assert.deepEqual(groupCount(0, null), { key: "groupNoFiles", values: {}, partly: false });
  });
});

describe("the comment on the line of a band", () => {
  it("shows each line break as a middle dot, with no dot for a blank line", () => {
    assert.equal(commentLine("Show the totals of the cart\n\nThe coupon applies to each line."), "Show the totals of the cart · The coupon applies to each line.");
    assert.equal(commentLine("One\r\nTwo\n"), "One · Two");
    assert.equal(commentLine("  indented  \n   \nlast"), "indented · last");
    assert.equal(commentLine("One line"), "One line");
  });
});
