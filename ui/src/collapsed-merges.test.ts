// Tests of which merges the Log collapses as the user collapses and expands them, one or all at once (#219).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  anyCollapsed,
  collapse,
  collapseAll,
  expand,
  expandAll,
  isCollapsed,
  NONE_COLLAPSED,
  pressedOfMerges,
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
