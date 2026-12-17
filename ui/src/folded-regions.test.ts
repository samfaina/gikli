// Tests of the folded regions of a side of a diff (#360): which key brings them back, which of them it takes from the line of
// the cursor, and whether that line shows, to be kept where it is.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isInView, isShowBesideKey, regionsBesideLine } from "./folded-regions.ts";

/** A file of 100 lines with a region folded at its start, one in its middle and one at its end. */
const START = { first: 1, last: 10 };
const MIDDLE = { first: 20, last: 30 };
const END = { first: 90, last: 100 };
const FOLDED = [START, MIDDLE, END];

describe("which folded regions the key brings back", () => {
  it("takes the region right above the cursor's line", () => {
    assert.deepEqual(regionsBesideLine(FOLDED, 31), [MIDDLE]);
  });

  it("takes the region right below the cursor's line", () => {
    assert.deepEqual(regionsBesideLine(FOLDED, 19), [MIDDLE]);
  });

  it("takes both when there is one on each side", () => {
    const next = { first: 32, last: 40 };
    assert.deepEqual(regionsBesideLine([MIDDLE, next], 31), [MIDDLE, next]);
  });

  it("takes none when none touches the cursor's line", () => {
    assert.deepEqual(regionsBesideLine(FOLDED, 15), []);
    assert.deepEqual(regionsBesideLine(FOLDED, 32), []);
    assert.deepEqual(regionsBesideLine(FOLDED, 18), []);
  });

  it("takes the region at the start of the file from the line below it", () => {
    assert.deepEqual(regionsBesideLine(FOLDED, 11), [START]);
  });

  it("takes the region at the end of the file from the line above it", () => {
    assert.deepEqual(regionsBesideLine(FOLDED, 89), [END]);
  });

  // Ctrl+Home and Ctrl+End leave the cursor inside a region at an end of the file.
  it("takes the region that holds the cursor's line", () => {
    assert.deepEqual(regionsBesideLine(FOLDED, 1), [START]);
    assert.deepEqual(regionsBesideLine(FOLDED, 100), [END]);
  });

  it("takes nothing of a region already expanded, which is no longer among the folded ones", () => {
    assert.deepEqual(regionsBesideLine([START, END], 31), []);
  });
});

/** A keydown with the shortcut key already held, as `key` and `code` name it. */
function press(key: string, code: string, modifiers: { shiftKey?: boolean; altKey?: boolean } = {}) {
  return { key, code, shiftKey: false, altKey: false, ...modifiers };
}

describe("which key brings the folded regions back", () => {
  it("takes = and NumPad+ of a US keyboard", () => {
    assert.equal(isShowBesideKey(press("=", "Equal")), true);
    assert.equal(isShowBesideKey(press("+", "NumpadAdd")), true);
  });

  // The Spanish layout types = with Shift+0, and an inverted exclamation mark where a US keyboard has =.
  it("takes = wherever a layout has it, Shift held included, and the key where a US keyboard has it", () => {
    assert.equal(isShowBesideKey(press("=", "Digit0", { shiftKey: true })), true);
    assert.equal(isShowBesideKey(press("\u00a1", "Equal")), true);
    assert.equal(isShowBesideKey(press("Dead", "Equal")), true);
  });

  // Dvorak has ] where a US keyboard has =, and Ctrl+] indents.
  it("leaves a bracket typed where a US keyboard has = to indent", () => {
    assert.equal(isShowBesideKey(press("]", "Equal")), false);
    assert.equal(isShowBesideKey(press("[", "Equal")), false);
  });

  it("leaves AltGr, which arrives with Alt, to type its character", () => {
    assert.equal(isShowBesideKey(press("=", "Digit0", { altKey: true })), false);
    assert.equal(isShowBesideKey(press("}", "Equal", { altKey: true })), false);
  });

  it("leaves the other keys, and Shift with a key taken by its place", () => {
    assert.equal(isShowBesideKey(press("s", "KeyS")), false);
    assert.equal(isShowBesideKey(press("+", "Equal", { shiftKey: true })), false);
  });
});

describe("whether the cursor's line is in view", () => {
  it("is while any of it shows, at the top or at the foot", () => {
    assert.equal(isInView(0, 18, 400), true);
    assert.equal(isInView(-10, 18, 400), true);
    assert.equal(isInView(399, 18, 400), true);
  });

  it("is not once all of it is above or below", () => {
    assert.equal(isInView(-18, 18, 400), false);
    assert.equal(isInView(400, 18, 400), false);
  });
});
