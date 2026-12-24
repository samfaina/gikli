// Tests of which rows of the changes view are selected after a click, a menu, a drag or a new read (#340).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createRowSelection, type RowGroup } from "./row-selection.ts";

/** A selection over the rows each group shows, which a test changes to stand for a new read. */
function selectionOver(shown: Partial<Record<RowGroup, string[]>>) {
  return createRowSelection((group) => shown[group] ?? []);
}

/** A click with no key held, Shift+click and Ctrl+click (Cmd+click on macOS). */
const plain = { range: false, toggle: false };
const shift = { range: true, toggle: false };
const ctrl = { range: false, toggle: true };

describe("the selection of rows in the changes view", () => {
  it("selects only the clicked row", () => {
    const selection = selectionOver({ changelist: ["a", "b", "c"] });

    selection.click("changelist", "a", plain);
    selection.click("changelist", "b", plain);

    assert.deepEqual(selection.paths(), ["b"]);
    assert.equal(selection.has("changelist", "b"), true);
    assert.equal(selection.has("changelist", "a"), false);
  });

  it("selects the rows between the anchor and a row Shift+clicked, in the order the group shows them", () => {
    const selection = selectionOver({ changelist: ["d", "b", "c", "a"] });

    selection.click("changelist", "c", plain);
    selection.click("changelist", "d", shift);
    assert.deepEqual(selection.paths(), ["d", "b", "c"]);

    // The anchor stays, so the next range starts from it too.
    selection.click("changelist", "a", shift);
    assert.deepEqual(selection.paths(), ["c", "a"]);
  });

  it("selects only the clicked row on Shift+click with no anchor in the group", () => {
    const shown: Partial<Record<RowGroup, string[]>> = { changelist: ["a", "b", "c"] };
    const selection = selectionOver(shown);

    // Nothing was clicked yet.
    selection.click("changelist", "b", shift);
    assert.deepEqual(selection.paths(), ["b"]);

    // The anchor's row left the group, so the clicked row becomes the anchor.
    shown.changelist = ["a", "c", "d"];
    selection.click("changelist", "c", shift);
    assert.deepEqual(selection.paths(), ["c"]);
    selection.click("changelist", "d", shift);
    assert.deepEqual(selection.paths(), ["c", "d"]);
  });

  it("adds or removes a row on Ctrl+click, and moves the anchor to it", () => {
    const selection = selectionOver({ changelist: ["a", "b", "c", "d"] });

    selection.click("changelist", "a", plain);
    selection.click("changelist", "c", ctrl);
    assert.deepEqual(selection.paths(), ["a", "c"]);
    selection.click("changelist", "a", ctrl);
    assert.deepEqual(selection.paths(), ["c"]);

    // The anchor is the row just removed.
    selection.click("changelist", "b", shift);
    assert.deepEqual(selection.paths(), ["a", "b"]);
  });

  it("extends a Shift+click from the row Ctrl+click just added", () => {
    const selection = selectionOver({ changelist: ["a", "b", "c", "d"] });

    selection.click("changelist", "a", plain);
    selection.click("changelist", "c", ctrl);
    selection.click("changelist", "d", shift);

    assert.deepEqual(selection.paths(), ["c", "d"]);
  });

  it("can be left empty by Ctrl+click", () => {
    const selection = selectionOver({ changelist: ["a", "b"] });

    selection.click("changelist", "a", plain);
    selection.click("changelist", "a", ctrl);

    assert.deepEqual(selection.paths(), []);
    assert.equal(selection.has("changelist", "a"), false);
  });

  it("starts a selection in the group of a clicked row of another group, whatever key is held", () => {
    const selection = selectionOver({ changelist: ["a", "b"], staged: ["a", "c"], unstaged: ["d"], unversioned: ["e"], ignored: ["f"] });

    selection.click("changelist", "a", plain);
    for (const [group, path, keys] of [
      ["staged", "a", shift],
      ["unstaged", "d", ctrl],
      ["unversioned", "e", plain],
      ["ignored", "f", ctrl],
      ["changelist", "b", shift],
    ] as const) {
      selection.click(group, path, keys);

      assert.equal(selection.group(), group);
      assert.deepEqual(selection.paths(), [path], `after the click in ${group}`);
    }
  });

  it("acts on the selection for a menu or a drag on one of its rows, and on that row alone outside it", () => {
    const selection = selectionOver({ changelist: ["a", "b", "c"], staged: ["a"] });
    selection.click("changelist", "a", plain);
    selection.click("changelist", "b", ctrl);

    selection.include("changelist", "a");
    assert.deepEqual(selection.paths(), ["a", "b"]);

    selection.include("changelist", "c");
    assert.deepEqual(selection.paths(), ["c"]);

    // A row of another group is outside the selection, even with the path of a selected file.
    selection.include("staged", "a");
    assert.equal(selection.group(), "staged");
    assert.equal(selection.has("staged", "a"), true);
    assert.equal(selection.has("changelist", "a"), false);
  });

  it("keeps, once the rows are drawn again, the selected rows that are still in their group", () => {
    const shown: Partial<Record<RowGroup, string[]>> = { unstaged: ["a", "b", "c"] };
    const selection = selectionOver(shown);
    selection.click("unstaged", "a", plain);
    selection.click("unstaged", "c", shift);

    // Another group showing a path does not keep it selected.
    shown.unstaged = ["c", "a"];
    shown.staged = ["b"];
    selection.drawn();
    assert.deepEqual(selection.paths(), ["a", "c"]);

    shown.unstaged = [];
    selection.drawn();
    assert.deepEqual(selection.paths(), []);
  });

  // The lead is the row the view draws as the main one of several (#520).
  describe("the lead", () => {
    const rows = ["a", "b", "c", "d"];

    it("is none while nothing is selected, and the clicked row after a click", () => {
      const selection = selectionOver({ changelist: rows });
      assert.equal(selection.lead(), null);

      selection.click("changelist", "b", plain);
      assert.equal(selection.lead(), "b");
    });

    it("stays on the row a Shift+click extends the selection from, whichever way it goes", () => {
      const selection = selectionOver({ changelist: rows });
      selection.click("changelist", "c", plain);

      selection.click("changelist", "d", shift);
      assert.equal(selection.lead(), "c");
      selection.click("changelist", "a", shift);
      assert.equal(selection.lead(), "c");
    });

    it("is the row a Ctrl+click adds", () => {
      const selection = selectionOver({ changelist: rows });
      selection.click("changelist", "c", plain);
      selection.click("changelist", "a", ctrl);

      assert.equal(selection.lead(), "a");
    });

    it("goes to the last of the rows still selected when a Ctrl+click takes the anchor away", () => {
      const selection = selectionOver({ changelist: rows });
      selection.click("changelist", "d", plain);
      selection.click("changelist", "a", ctrl);
      selection.click("changelist", "b", ctrl);

      selection.click("changelist", "b", ctrl);
      assert.deepEqual(selection.paths(), ["d", "a"]);
      assert.equal(selection.lead(), "a");

      selection.click("changelist", "a", ctrl);
      selection.click("changelist", "d", ctrl);
      assert.equal(selection.lead(), null);
    });

    it("goes to the last of the rows still selected when its row leaves the list, and to none when all of them do", () => {
      const shown: Partial<Record<RowGroup, string[]>> = { changelist: rows };
      const selection = selectionOver(shown);
      selection.click("changelist", "b", plain);
      selection.click("changelist", "d", shift);
      assert.equal(selection.lead(), "b");

      shown.changelist = ["a", "c", "d"];
      selection.drawn();
      assert.equal(selection.lead(), "d");

      shown.changelist = ["a"];
      selection.drawn();
      assert.equal(selection.lead(), null);
    });

    it("stays where it is for a menu on a selected row, and goes to the row of a menu outside the selection", () => {
      const selection = selectionOver({ changelist: rows });
      selection.click("changelist", "a", plain);
      selection.click("changelist", "c", shift);

      selection.include("changelist", "b");
      assert.equal(selection.lead(), "a");
      selection.include("changelist", "d");
      assert.equal(selection.lead(), "d");
    });
  });

  // So that a selection of conflicted files never takes the actions of another group (#443).
  it("keeps conflicted files in a group of their own, never selected with a file of another group", () => {
    const shown: Partial<Record<RowGroup, string[]>> = { conflicts: ["a", "b", "c"], ignored: ["d"], changelist: ["e"] };
    const selection = selectionOver(shown);

    selection.click("conflicts", "a", plain);
    selection.click("conflicts", "c", shift);
    assert.deepEqual(selection.paths(), ["a", "b", "c"]);
    selection.click("conflicts", "b", ctrl);
    selection.drawn();
    assert.deepEqual(selection.paths(), ["a", "c"]);

    for (const [group, path, keys] of [
      ["ignored", "d", ctrl],
      ["conflicts", "a", shift],
      ["changelist", "e", ctrl],
      ["conflicts", "b", ctrl],
    ] as const) {
      selection.click(group, path, keys);

      assert.equal(selection.group(), group);
      assert.deepEqual(selection.paths(), [path], `after the click in ${group}`);
    }
  });
});
