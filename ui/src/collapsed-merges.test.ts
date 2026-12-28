// Tests of which merges the Log collapses as the user collapses and expands them, one or all at once (#219), and of what the
// keys do to the merge selected (#546).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  anyCollapsed,
  collapse,
  collapseAll,
  expand,
  expandAll,
  isCollapsed,
  mergeKey,
  NONE_COLLAPSED,
  pressedOfMerges,
  type LogAtKey,
} from "./collapsed-merges.ts";

describe("which merges the log collapses", () => {
  it("collapses none to begin with", () => {
    assert.equal(isCollapsed(NONE_COLLAPSED, "m1"), false);
    assert.equal(anyCollapsed(NONE_COLLAPSED), false);
  });

  it("collapses a merge, and expands it again", () => {
    const collapsed = collapse(NONE_COLLAPSED, "m1");

    assert.equal(isCollapsed(collapsed, "m1"), true);
    assert.equal(isCollapsed(collapsed, "m2"), false);
    assert.equal(anyCollapsed(collapsed), true);
    assert.deepEqual(expand(collapsed, ["m1"]), NONE_COLLAPSED);
  });

  it("collapses every merge after Collapse all, merges that arrive later too", () => {
    const all = collapseAll();

    assert.equal(isCollapsed(all, "m1"), true);
    assert.equal(isCollapsed(all, "arrives-later"), true);
    assert.equal(anyCollapsed(all), true);
  });

  it("keeps the merges expanded after Collapse all as exceptions, and the mode stays", () => {
    const all = expand(collapseAll(), ["m1", "m2"]);

    assert.equal(isCollapsed(all, "m1"), false);
    assert.equal(isCollapsed(all, "m2"), false);
    assert.equal(isCollapsed(all, "m3"), true);
    assert.equal(isCollapsed(collapse(all, "m1"), "m1"), true, "collapsing an exception again");
    assert.equal(isCollapsed(collapse(all, "m1"), "m2"), false);
  });

  it("forgets every collapsed merge and leaves the mode after Expand all", () => {
    assert.deepEqual(expandAll(), NONE_COLLAPSED);
    assert.equal(anyCollapsed(expand(collapseAll(), ["m1"])), true, "Collapse all with exceptions still collapses");
  });

  it("presses Expand all while every merge is expanded, as the log opens", () => {
    assert.equal(pressedOfMerges(NONE_COLLAPSED), "expanded");
    assert.equal(pressedOfMerges(expandAll()), "expanded");
    assert.equal(pressedOfMerges(expand(collapse(NONE_COLLAPSED, "m1"), ["m1"])), "expanded");
  });

  it("presses Collapse all while every merge is collapsed, merges that arrive later too", () => {
    assert.equal(pressedOfMerges(collapseAll()), "collapsed");
    assert.equal(pressedOfMerges(collapse(expand(collapseAll(), ["m1"]), "m1")), "collapsed", "an exception collapsed again");
  });

  it("presses neither while some merges are collapsed and some are not", () => {
    assert.equal(pressedOfMerges(collapse(NONE_COLLAPSED, "m1")), null);
    assert.equal(pressedOfMerges(expand(collapseAll(), ["m1"])), null);
  });

  it("collapses a merge once, however often the user collapses it", () => {
    const twice = collapse(collapse(NONE_COLLAPSED, "m1"), "m1");

    assert.deepEqual(twice.collapsed, ["m1"]);
  });
});

/** A key pressed with no modifier. */
const pressed = (key: string) => ({ key, ctrlKey: false, altKey: false, metaKey: false });

/** The rows of a log on screen: the merges `m1` and `m2`, then the commit `c1`. */
const rows = [
  { hash: "m1", parents: ["m2", "c1"] },
  { hash: "m2", parents: ["c1", "c0"] },
  { hash: "c1", parents: ["c0"] },
];

/** A log with every merge expanded and the merge `m1` selected alone, but for what `changed` says. */
const logWith = (changed: Partial<LogAtKey> = {}): LogAtKey => ({
  selection: new Set(["m1"]),
  onScreen: rows,
  merges: NONE_COLLAPSED,
  search: false,
  changing: false,
  ...changed,
});

describe("what the keys do to the merge selected", () => {
  it("collapses an expanded merge with -", () => {
    assert.deepEqual(mergeKey(pressed("-"), logWith()), { collapse: "m1" });
  });

  it("does nothing while a change of the merges collapsed is under way, as its state is not settled", () => {
    assert.equal(mergeKey(pressed("-"), logWith({ changing: true })), null);
    assert.equal(mergeKey(pressed("+"), logWith({ changing: true, merges: collapseAll() })), null);
  });

  it("does nothing for any other key, the left and right arrows among them", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "Enter", " ", "=", "_", "*"]) {
      assert.equal(mergeKey(pressed(key), logWith()), null, key);
      assert.equal(mergeKey(pressed(key), logWith({ merges: collapseAll() })), null, key);
    }
  });

  it("does nothing with Ctrl, Alt or Cmd held", () => {
    for (const held of ["ctrlKey", "altKey", "metaKey"]) {
      assert.equal(mergeKey({ ...pressed("-"), [held]: true }, logWith()), null, held);
      assert.equal(mergeKey({ ...pressed("+"), [held]: true }, logWith({ merges: collapseAll() })), null, held);
    }
  });

  it("counts only the commits selected that are on screen, as the commit menu does", () => {
    // A commit a collapsed merge hid since it was selected stays in the selection, and shows nowhere.
    const selection = new Set(["m1", "hidden"]);

    assert.deepEqual(mergeKey(pressed("-"), logWith({ selection })), { collapse: "m1" });
    assert.equal(mergeKey(pressed("-"), logWith({ selection: new Set(["hidden"]) })), null, "none on screen");
  });

  it("does nothing in a text search, which ignores collapsed merges", () => {
    assert.equal(mergeKey(pressed("-"), logWith({ search: true })), null);
    assert.equal(mergeKey(pressed("+"), logWith({ search: true, merges: collapseAll() })), null);
  });

  it("does nothing with no commit or several selected, or on a commit that is not a merge", () => {
    assert.equal(mergeKey(pressed("-"), logWith({ selection: new Set() })), null, "none");
    assert.equal(mergeKey(pressed("-"), logWith({ selection: new Set(["m1", "m2"]) })), null, "several merges");
    assert.equal(mergeKey(pressed("-"), logWith({ selection: new Set(["c1"]) })), null, "not a merge");
  });

  it("does nothing on a merge already in that state", () => {
    assert.equal(mergeKey(pressed("+"), logWith()), null, "expanded already");
    assert.equal(mergeKey(pressed("-"), logWith({ merges: collapse(NONE_COLLAPSED, "m1") })), null, "collapsed already");
    assert.equal(mergeKey(pressed("-"), logWith({ merges: collapseAll() })), null, "collapsed by Collapse all");
    assert.deepEqual(mergeKey(pressed("-"), logWith({ merges: expand(collapseAll(), ["m1"]) })), { collapse: "m1" }, "its exception");
  });

  it("expands a collapsed merge with +", () => {
    assert.deepEqual(mergeKey(pressed("+"), logWith({ merges: collapse(NONE_COLLAPSED, "m1") })), { expand: "m1" });
  });
});
