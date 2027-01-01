// Tests of how many lines of a long tooltip show and how many are left out, given the room (#576).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { linesShown } from "./tooltip-lines.ts";

describe("how much of a long tooltip shows", () => {
  it("shows a text of up to 12 lines whole", () => {
    assert.deepEqual(linesShown(1, 40), { shown: 1, left: 0 });
    assert.deepEqual(linesShown(12, 40), { shown: 12, left: 0 });
  });

  it("shows the first 10 of a longer one, and says how many are left out", () => {
    assert.deepEqual(linesShown(13, 40), { shown: 10, left: 3 });
    assert.deepEqual(linesShown(62, 40), { shown: 10, left: 52 });
  });

  it("shows fewer where there is no room for those and the line that counts the rest", () => {
    assert.deepEqual(linesShown(62, 11), { shown: 10, left: 52 });
    assert.deepEqual(linesShown(62, 10), { shown: 9, left: 53 });
    assert.deepEqual(linesShown(62, 4), { shown: 3, left: 59 });
  });

  it("cuts a short text too where it has no room whole", () => {
    assert.deepEqual(linesShown(8, 8), { shown: 8, left: 0 });
    assert.deepEqual(linesShown(8, 6), { shown: 5, left: 3 });
  });

  it("shows a line at least, however little room there is", () => {
    assert.deepEqual(linesShown(5, 0), { shown: 1, left: 4 });
  });
});
