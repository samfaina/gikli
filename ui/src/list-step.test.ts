// Tests of where the keys take the selection in a list: the stashes of the Stashes view and the files of one (#215), and the
// options of the list a select opens, typed names among them (#469). And where they take the focus in a menu (#471).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { choiceKey, isTyping, type KeyPress, stepItem, stepOption, stepRowItem, stepSelection, treeKey, type TreePlace, typedOption, typeText } from "./list-step.ts";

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

describe("where a key takes the option in focus in a list of choices", () => {
  const plain = [{ label: "main" }, { label: "develop" }, { label: "feature/login" }];
  const withPrompt = [{ label: "Recent searches", disabled: true }, { label: "fix" }, { label: "docs" }];

  it("moves as in any list", () => {
    assert.equal(stepOption(plain, 0, "ArrowDown"), 1);
    assert.equal(stepOption(plain, 1, "ArrowUp"), 0);
    assert.equal(stepOption(plain, 1, "Home"), 0);
    assert.equal(stepOption(plain, 1, "End"), 2);
    assert.equal(stepOption(plain, 2, "ArrowDown"), 2);
  });

  it("passes over a disabled option, and stays where it is when there is none beyond it", () => {
    const gap = [{ label: "a" }, { label: "b", disabled: true }, { label: "c" }];
    assert.equal(stepOption(gap, 0, "ArrowDown"), 2);
    assert.equal(stepOption(gap, 2, "ArrowUp"), 0);
    assert.equal(stepOption(withPrompt, 1, "ArrowUp"), 1);
    assert.equal(stepOption(withPrompt, 2, "Home"), 1);
    assert.equal(stepOption(withPrompt, -1, "ArrowDown"), 1);
  });

  it("jumps a page with PageUp and PageDown, staying at the ends and passing over a disabled option", () => {
    const many = Array.from({ length: 25 }, (_, index) => ({ label: String(index), disabled: index === 0 }));
    assert.equal(stepOption(many, 1, "PageDown"), 11);
    assert.equal(stepOption(many, 20, "PageDown"), 24);
    assert.equal(stepOption(many, 24, "PageUp"), 14);
    assert.equal(stepOption(many, 5, "PageUp"), 1);
  });

  it("goes nowhere for another key, or with no option to go to", () => {
    assert.equal(stepOption(plain, 0, "Enter"), null);
    assert.equal(stepOption([], -1, "ArrowDown"), null);
    assert.equal(stepOption([{ label: "a", disabled: true }], -1, "End"), null);
  });
});

describe("the option typed text goes to", () => {
  const branches = [{ label: "main" }, { label: "develop" }, { label: "Docs" }, { label: "release/1.2" }];

  it("is the first whose name starts with it from the one in focus, whatever the case", () => {
    assert.equal(typedOption(branches, 0, "de"), 1);
    assert.equal(typedOption(branches, 0, "DO"), 2);
    assert.equal(typedOption(branches, 1, "de"), 1);
    assert.equal(typedOption(branches, 3, "mai"), 0);
    assert.equal(typedOption(branches, -1, "release/"), 3);
  });

  it("goes on to the next one with a letter typed once or again and again", () => {
    assert.equal(typedOption(branches, -1, "d"), 1);
    assert.equal(typedOption(branches, 1, "d"), 2);
    assert.equal(typedOption(branches, 2, "dd"), 1);
  });

  it("is none when no name starts with it, or the only one is disabled", () => {
    assert.equal(typedOption(branches, 0, "x"), null);
    assert.equal(typedOption([{ label: "Recent searches", disabled: true }], -1, "r"), null);
    assert.equal(typedOption([], -1, "a"), null);
  });
});

describe("the text typed so far", () => {
  it("grows while the keys follow one another, and starts again after a pause", () => {
    const first = typeText(null, "d", 0);
    const second = typeText(first, "o", 500);
    assert.equal(second.text, "do");
    assert.equal(typeText(second, "m", 1501).text, "m");
  });

  it("counts as being typed only until the pause", () => {
    const typed = typeText(null, "d", 0);
    assert.equal(isTyping(typed, 900), true);
    assert.equal(isTyping(typed, 1001), false);
    assert.equal(isTyping(null, 0), false);
  });
});

describe("what a key does on a select", () => {
  const press = (key: string, held: Partial<KeyPress> = {}): KeyPress => ({
    key,
    code: key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    isComposing: false,
    ...held,
  });

  it("opens it with Enter, Space, Alt+Down and the arrow keys", () => {
    for (const key of ["Enter", " ", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"]) {
      assert.equal(choiceKey(press(key), false, false), "open");
    }
    assert.equal(choiceKey(press("ArrowDown", { altKey: true }), false, false), "open");
  });

  it("opens it on the name the user starts to type", () => {
    assert.equal(choiceKey(press("d"), false, false), "type");
  });

  it("leaves a closed select its other keys, Escape and Tab and shortcuts among them", () => {
    for (const key of ["Escape", "Tab", "Home", "End", "F5", "Shift"]) {
      assert.equal(choiceKey(press(key), false, false), null);
    }
    assert.equal(choiceKey(press("Enter", { ctrlKey: true }), false, false), null);
    assert.equal(choiceKey(press("w", { ctrlKey: true }), false, false), null);
    assert.equal(choiceKey(press("w", { metaKey: true }), false, false), null);
    assert.equal(choiceKey(press("ArrowLeft", { altKey: true }), false, false), null);
    assert.equal(choiceKey(press("d", { isComposing: true }), false, false), null);
  });

  it("moves in an open list with the arrow keys, Home, End and typed text", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End", "PageUp", "PageDown"]) {
      assert.equal(choiceKey(press(key), true, false), "move");
    }
    assert.equal(choiceKey(press("d"), true, false), "type");
  });

  it("chooses with Enter or Space, unless Space goes on a name being typed", () => {
    assert.equal(choiceKey(press("Enter"), true, false), "choose");
    assert.equal(choiceKey(press(" "), true, false), "choose");
    assert.equal(choiceKey(press(" "), true, true), "type");
    assert.equal(choiceKey(press("Enter"), true, true), "choose");
  });

  it("takes the shortcut that saves a form while the list is open, so the form is not saved with the option chosen before", () => {
    assert.equal(choiceKey(press("Enter", { ctrlKey: true }), true, false), "choose");
    assert.equal(choiceKey(press("Enter", { metaKey: true }), true, false), "choose");
    assert.equal(choiceKey(press("w", { ctrlKey: true }), true, false), null);
  });

  it("closes an open list with Escape, and with Tab moves on", () => {
    assert.equal(choiceKey(press("Escape"), true, false), "close");
    assert.equal(choiceKey(press("Tab"), true, false), "leave");
    // WebKitGTK reports Shift+Tab with "Unidentified" as its key.
    assert.equal(choiceKey(press("Unidentified", { code: "Tab" }), true, false), "leave");
  });
});

describe("where a key takes the focus in a menu", () => {
  it("goes to the next item on ArrowDown and to the one before on ArrowUp", () => {
    assert.equal(stepItem(1, "ArrowDown", 4), 2);
    assert.equal(stepItem(1, "ArrowUp", 4), 0);
  });

  it("goes around the ends", () => {
    assert.equal(stepItem(3, "ArrowDown", 4), 0);
    assert.equal(stepItem(0, "ArrowUp", 4), 3);
    assert.equal(stepItem(0, "ArrowDown", 1), 0);
  });

  it("starts on the first item with ArrowDown and on the last with ArrowUp, from the menu itself", () => {
    assert.equal(stepItem(-1, "ArrowDown", 4), 0);
    assert.equal(stepItem(-1, "ArrowUp", 4), 3);
  });

  it("goes to the first and the last item on Home and End", () => {
    assert.equal(stepItem(2, "Home", 4), 0);
    assert.equal(stepItem(1, "End", 4), 3);
    assert.equal(stepItem(-1, "End", 4), 3);
  });

  it("does nothing for another key, or in a menu where no item takes the focus", () => {
    assert.equal(stepItem(1, "Enter", 4), null);
    assert.equal(stepItem(1, "PageDown", 4), null);
    assert.equal(stepItem(-1, "ArrowDown", 0), null);
    assert.equal(stepItem(-1, "Home", 0), null);
  });
});

/** The focus on the second of three stashes, open, whose second file of four shows its diff. */
const onStash: TreePlace = { on: "stash", stash: 1, stashes: 3, file: 1, files: 4 };
/** The focus on that file. */
const onFile: TreePlace = { ...onStash, on: "file" };

describe("the keys on a stash", () => {
  it("go from stash to stash with Up, Down, Home and End, never through the files", () => {
    assert.deepEqual(treeKey("ArrowDown", onStash), { stash: 2 });
    assert.deepEqual(treeKey("ArrowUp", onStash), { stash: 0 });
    assert.deepEqual(treeKey("Home", onStash), { stash: 0 });
    assert.deepEqual(treeKey("End", onStash), { stash: 2 });
  });

  it("stay at the ends", () => {
    assert.deepEqual(treeKey("ArrowDown", { ...onStash, stash: 2 }), { stash: 2 });
    assert.deepEqual(treeKey("ArrowUp", { ...onStash, stash: 0 }), { stash: 0 });
  });

  it("unstash it with Enter and drop it with Delete", () => {
    assert.equal(treeKey("Enter", onStash), "unstash");
    assert.equal(treeKey("Delete", onStash), "drop");
  });

  it("go to the file selected in it with Right", () => {
    assert.deepEqual(treeKey("ArrowRight", onStash), { file: 1 });
  });

  it("stay with Right while it has no file to go to", () => {
    assert.equal(treeKey("ArrowRight", { ...onStash, file: -1, files: 0 }), null);
  });

  it("do nothing with Left, nor with any other key", () => {
    assert.equal(treeKey("ArrowLeft", onStash), null);
    assert.equal(treeKey("Escape", onStash), null);
    assert.equal(treeKey("Tab", onStash), null);
    assert.equal(treeKey("a", onStash), null);
  });
});

describe("the keys on a file", () => {
  it("choose a file with Up, Down, Home and End, staying at the ends", () => {
    assert.deepEqual(treeKey("ArrowDown", onFile), { file: 2 });
    assert.deepEqual(treeKey("ArrowUp", onFile), { file: 0 });
    assert.deepEqual(treeKey("Home", onFile), { file: 0 });
    assert.deepEqual(treeKey("End", onFile), { file: 3 });
    assert.deepEqual(treeKey("ArrowDown", { ...onFile, file: 3 }), { file: 3 });
    assert.deepEqual(treeKey("ArrowUp", { ...onFile, file: 0 }), { file: 0 });
  });

  it("go back to the stash with Left", () => {
    assert.deepEqual(treeKey("ArrowLeft", onFile), { stash: 1 });
  });

  it("do nothing with Enter or Delete, which act on a stash", () => {
    assert.equal(treeKey("Enter", onFile), null);
    assert.equal(treeKey("Delete", onFile), null);
  });

  it("do nothing with Right", () => {
    assert.equal(treeKey("ArrowRight", onFile), null);
  });
});

describe("where a key takes the focus in a menu whose rows hold several buttons", () => {
  /** Two rows of two buttons, one of a single button and another of two, as the list of the Repository selector. */
  const rows = [2, 2, 1, 2];

  it("goes to the next row and to the one before with the up and down keys, on the button in the same place", () => {
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 0 }, "ArrowDown"), { row: 1, column: 0 });
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 1 }, "ArrowDown"), { row: 1, column: 1 });
    assert.deepEqual(stepRowItem(rows, { row: 1, column: 0 }, "ArrowUp"), { row: 0, column: 0 });
  });

  it("keeps its column past a row that has fewer buttons, whose last one stands for it", () => {
    const short = stepRowItem(rows, { row: 1, column: 1 }, "ArrowDown");
    assert.deepEqual(short, { row: 2, column: 1 });
    assert.deepEqual(stepRowItem(rows, short, "ArrowDown"), { row: 3, column: 1 });
    assert.deepEqual(stepRowItem(rows, short, "ArrowUp"), { row: 1, column: 1 });
    assert.deepEqual(stepRowItem(rows, short, "ArrowLeft"), { row: 2, column: 0 });
  });

  it("goes around the ends from row to row", () => {
    assert.deepEqual(stepRowItem(rows, { row: 3, column: 1 }, "ArrowDown"), { row: 0, column: 1 });
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 0 }, "ArrowUp"), { row: 3, column: 0 });
  });

  it("goes along the buttons of the row with the left and right keys, and stops at its ends", () => {
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 0 }, "ArrowRight"), { row: 0, column: 1 });
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 1 }, "ArrowLeft"), { row: 0, column: 0 });
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 1 }, "ArrowRight"), { row: 0, column: 1 });
    assert.deepEqual(stepRowItem(rows, { row: 1, column: 0 }, "ArrowLeft"), { row: 1, column: 0 });
  });

  it("goes to the first and the last row on Home and End", () => {
    assert.deepEqual(stepRowItem(rows, { row: 2, column: 0 }, "Home"), { row: 0, column: 0 });
    assert.deepEqual(stepRowItem(rows, { row: 0, column: 1 }, "End"), { row: 3, column: 1 });
  });

  it("starts on the first button of the first row, or of the last with ArrowUp, from the menu itself", () => {
    assert.deepEqual(stepRowItem(rows, null, "ArrowDown"), { row: 0, column: 0 });
    assert.deepEqual(stepRowItem(rows, null, "ArrowUp"), { row: 3, column: 0 });
    assert.equal(stepRowItem(rows, null, "ArrowRight"), null);
  });

  it("does nothing for another key, or in a menu with no rows", () => {
    assert.equal(stepRowItem(rows, { row: 0, column: 0 }, "Enter"), null);
    assert.equal(stepRowItem([], null, "ArrowDown"), null);
  });
});
