// Tests of where the arrow keys take the selection in a list of the Stashes view: the stashes, and the files of one (#215).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { stepSelection } from "./list-step.ts";

describe("where the arrow keys take the selection in a list", () => {
  it("goes to the next row on ArrowDown and to the one before on ArrowUp", () => {
    assert.equal(stepSelection(1, "ArrowDown", 4), 2);
    assert.equal(stepSelection(1, "ArrowUp", 4), 0);
  });

  it("stays on the first and the last row at the ends", () => {
    assert.equal(stepSelection(0, "ArrowUp", 4), 0);
    assert.equal(stepSelection(3, "ArrowDown", 4), 3);
  });

  it("starts on the first row when none is selected", () => {
    assert.equal(stepSelection(-1, "ArrowDown", 4), 0);
    assert.equal(stepSelection(-1, "ArrowUp", 4), 0);
  });

  it("goes to the first and the last row on Home and End", () => {
    assert.equal(stepSelection(2, "Home", 4), 0);
    assert.equal(stepSelection(1, "End", 4), 3);
  });

  it("does nothing for another key, or in an empty list", () => {
    assert.equal(stepSelection(1, "Enter", 4), null);
    assert.equal(stepSelection(-1, "ArrowDown", 0), null);
  });
});
