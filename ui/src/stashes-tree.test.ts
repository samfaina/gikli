import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createChoices, readingLeft, roomForFiles } from "./stashes-tree.ts";

describe("which answer counts when the user chooses again before one comes", () => {
  it("is that for the stash chosen last, whatever the order the answers come in", () => {
    const choices = createChoices();
    const first = choices.stash();
    const second = choices.stash();
    const third = choices.stash();

    assert.deepEqual([third(), first(), second()], [true, false, false]);
  });

  it("is not that for a file of a stash chosen before", () => {
    const choices = createChoices();
    const file = choices.file();

    choices.stash();

    assert.equal(file(), false);
  });

  it("is that for the file chosen last, and still that for the stash it is in", () => {
    const choices = createChoices();
    const stash = choices.stash();
    const first = choices.file();

    const second = choices.file();

    assert.deepEqual([stash(), first(), second()], [true, false, true]);
  });
});

describe("how long the words that say a stash is being read still stay", () => {
  const times = { reveal: 400, hold: 600 };

  it("is no time when what was read comes before they show", () => {
    assert.equal(readingLeft(100, times), 0);
  });

  it("is the rest of their least time on screen once they show", () => {
    assert.deepEqual([readingLeft(400, times), readingLeft(700, times)], [600, 300]);
  });

  it("is no time once they stayed that long", () => {
    assert.equal(readingLeft(1500, times), 0);
  });
});

describe("how far the list scrolls to show the files of a stash the keys chose", () => {
  const list = { top: 100, bottom: 500 };

  it("is nothing when the stash and its files are all in view", () => {
    assert.equal(roomForFiles({ top: 300, bottom: 500 }, list), 0);
  });

  it("is what hangs below the list", () => {
    assert.equal(roomForFiles({ top: 456, bottom: 556 }, list), 56);
  });

  it("stops where the row of the stash would leave the list, when its files do not fit", () => {
    assert.equal(roomForFiles({ top: 456, bottom: 1400 }, list), 356);
  });
});
