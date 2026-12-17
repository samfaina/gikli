// Tests of which folded regions of a side of a diff the key brings back, from the line of the cursor (#360).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { regionsBesideLine } from "./folded-regions.ts";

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
