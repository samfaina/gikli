// Tests of where each tab a start reopens goes in the strip and which one comes into view, whatever order their Projects open in
// (#400).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ReopenedTabs } from "./reopened-tabs.ts";

/** The strip, as the ids of its tabs (null for a clone's), once the tabs `added` are added to it in turn where `reopened` places them. */
function addAll(reopened: ReopenedTabs, added: readonly (number | null)[], strip: (number | null)[] = []): (number | null)[] {
  for (const id of added) {
    strip.splice(reopened.place(id, strip), 0, id);
  }
  return strip;
}

describe("where a reopened tab goes in the strip", () => {
  it("goes in the place the record gives it, whatever order the openings end in", () => {
    const reopened = new ReopenedTabs([4, 7, 9], null);
    assert.deepEqual(addAll(reopened, [9, 4, 7]), [4, 7, 9]);
    assert.deepEqual(addAll(new ReopenedTabs([4, 7, 9], null), [7, 9, 4]), [4, 7, 9]);
  });

  it("goes before a Project the user opened meanwhile, which the core's record holds after the reopened tabs", () => {
    // The tab 7 opened, then the user opened the Project of the tab 12 before the openings of 4 and 9 ended.
    assert.deepEqual(addAll(new ReopenedTabs([4, 7, 9], null), [7, 12, 9, 4]), [4, 7, 9, 12]);
  });

  it("goes before the tab of a clone the user started meanwhile, and the clone's Project then goes after it", () => {
    assert.deepEqual(addAll(new ReopenedTabs([4, 7, 9], null), [null, 9, 4, 7]), [4, 7, 9, null]);
  });
});

describe("where a tab the user opens while the tabs reopen goes in the strip", () => {
  it("goes after every tab added, as after the reopened ones the core holds", () => {
    const reopened = new ReopenedTabs([4, 7, 9], null);
    assert.equal(reopened.place(12, [7, 9]), 2);
    assert.equal(reopened.place(null, [7, 12]), 2);
  });

  it("goes in the place of the reopened tab it is, when the user opens the Project of one whose opening has not ended", () => {
    // The core knows the Project's folder as the tab 4's, which the window has not added yet.
    assert.equal(new ReopenedTabs([4, 7, 9], null).place(4, [7, 9, 12]), 0);
  });
});

describe("which reopened tab comes into view as it is added, while no tab is in view", () => {
  it("is the tab that was in front, whichever tab is added first", () => {
    const reopened = new ReopenedTabs([4, 7, 9], 7);
    assert.deepEqual([9, 4, 7].map((id) => reopened.comesIntoView(id)), [false, false, true]);
  });

  it("is the first tab of the record when none was in front", () => {
    const reopened = new ReopenedTabs([4, 7, 9], null);
    assert.deepEqual([9, 7, 4].map((id) => reopened.comesIntoView(id)), [false, false, true]);
  });

  it("is the first tab of the record when the tab in front is none of them", () => {
    const reopened = new ReopenedTabs([4, 7, 9], 3);
    assert.deepEqual([7, 4].map((id) => reopened.comesIntoView(id)), [false, true]);
  });
});
