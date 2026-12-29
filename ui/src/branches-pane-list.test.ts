// Tests of how the list of the Branches pane answers: what the keys do in its search and in the list, which row is in focus as
// the text, the toggle or a read changes what it lists, whether the branch picked is gone or only left out, and what comes of an
// answer that comes late (#548).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { listKey, type ListKeyPress } from "./branch-selector-list.ts";
import {
  createPaneReads,
  elementId,
  escapeEmpties,
  focusInSearch,
  NO_FOCUS,
  searchKey,
  tabStopRow,
  treeKey,
  type PaneRow,
} from "./branches-pane-list.ts";
import { stepOption } from "./list-step.ts";

/** A press of `key`, with no modifier but those given. */
function press(key: string, held: Partial<ListKeyPress> = {}): ListKeyPress {
  return { key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, ...held };
}

const all: PaneRow = { key: "all", kind: "all" };
const branch = (key: string): PaneRow => ({ key, kind: "branch" });
const directory = (key: string, open = true): PaneRow => ({ key, kind: "directory", open });

/** All branches, a directory with two branches, then a branch beside it. */
const rows: PaneRow[] = [all, directory("feature"), branch("feature/a"), branch("feature/b"), branch("main")];

describe("what the keys do in the search of the pane", () => {
  const keyed = (event: ListKeyPress, from: number, list = rows) => searchKey(event, list, from, listKey, stepOption);

  it("moves the row in focus with the arrows, as in the Branch selector, back to none past the first", () => {
    assert.deepEqual(keyed(press("ArrowDown"), -1), { do: "focus", row: 0 });
    assert.deepEqual(keyed(press("ArrowDown"), 1), { do: "focus", row: 2 });
    assert.deepEqual(keyed(press("ArrowUp"), 0), { do: "focus", row: -1 });
  });

  it("picks the branch in focus, or every branch from All branches, with Enter", () => {
    assert.deepEqual(keyed(press("Enter"), 2), { do: "pick", row: 2 });
    assert.deepEqual(keyed(press("Enter"), 0), { do: "pick", row: 0 });
  });

  it("opens or closes the directory in focus with Enter", () => {
    assert.deepEqual(keyed(press("Enter"), 1), { do: "toggle", row: 1 });
  });

  it("does nothing with Enter and no row in focus", () => {
    assert.equal(keyed(press("Enter"), -1), null);
  });

  it("leaves the keys of the text to the search", () => {
    for (const key of ["Home", "End", "ArrowLeft", "ArrowRight", " ", "a", "Backspace", "Tab", "Escape", "ContextMenu"]) {
      assert.equal(keyed(press(key), 2), null, key);
    }
  });
});

describe("what the keys do in the list of the pane", () => {
  const keyed = (event: ListKeyPress, from: number, list = rows) => treeKey(event, list, from, stepOption);

  it("goes through the rows with the arrows, Home and End, and stops at both ends", () => {
    assert.deepEqual(keyed(press("ArrowDown"), 0), { do: "focus", row: 1 });
    assert.deepEqual(keyed(press("ArrowDown"), 4), { do: "focus", row: 4 });
    assert.deepEqual(keyed(press("ArrowUp"), 0), { do: "focus", row: 0 });
    assert.deepEqual(keyed(press("End"), 0), { do: "focus", row: 4 });
    assert.deepEqual(keyed(press("Home"), 4), { do: "focus", row: 0 });
  });

  it("picks with Enter and with Space", () => {
    for (const key of ["Enter", " "]) {
      assert.deepEqual(keyed(press(key), 2), { do: "pick", row: 2 }, key);
      assert.deepEqual(keyed(press(key), 1), { do: "toggle", row: 1 }, key);
    }
  });

  it("closes an open directory with Left and opens a closed one with Right", () => {
    const closed = [directory("feature", false)];
    assert.deepEqual(keyed(press("ArrowLeft"), 1), { do: "toggle", row: 1 });
    assert.deepEqual(keyed(press("ArrowRight"), 0, closed), { do: "toggle", row: 0 });
  });

  it("does nothing with Left on a closed directory, Right on an open one, or either on a branch", () => {
    assert.equal(keyed(press("ArrowRight"), 1), null);
    assert.equal(keyed(press("ArrowLeft"), 0, [directory("feature", false)]), null);
    assert.equal(keyed(press("ArrowLeft"), 2), null);
    assert.equal(keyed(press("ArrowRight"), 2), null);
  });

  it("goes on in the search as the user types", () => {
    for (const key of ["a", "7", "/", "-", "Backspace", "Dead"]) {
      assert.deepEqual(keyed(press(key), 2), { do: "search" }, key);
    }
    assert.deepEqual(keyed(press("A", { shiftKey: true }), 2), { do: "search" });
    // AltGr, as for the # or @ of some keyboards, reads as Ctrl and Alt.
    assert.deepEqual(keyed(press("#", { ctrlKey: true, altKey: true }), 2), { do: "search" });
  });

  it("leaves shortcuts and named keys alone", () => {
    for (const key of ["Tab", "Escape", "F5", "Shift", "ContextMenu"]) {
      assert.equal(keyed(press(key), 2), null, key);
    }
    for (const held of ["ctrlKey", "altKey", "metaKey"] as const) {
      assert.equal(keyed(press("a", { [held]: true }), 2), null, held);
      assert.equal(keyed(press("ArrowDown", { [held]: true }), 2), null, held);
    }
    assert.equal(keyed(press("a", { isComposing: true }), 2), null);
  });
});

describe("what Escape does in the pane", () => {
  it("empties the search while it holds text", () => {
    assert.equal(escapeEmpties(press("Escape"), "cart"), true);
    assert.equal(escapeEmpties(press("Escape"), "  "), true);
  });

  it("is left to what is around the pane with no text", () => {
    assert.equal(escapeEmpties(press("Escape"), ""), false);
  });

  it("is left to the composition it ends", () => {
    assert.equal(escapeEmpties(press("Escape", { isComposing: true }), "cart"), false);
  });
});

describe("the row in focus of the search, as the list changes", () => {
  const found = [directory("feature"), branch("feature/a"), branch("main")];
  const none = NO_FOCUS;

  it("is the first match at once, no directory, so that Enter picks it", () => {
    assert.deepEqual(focusInSearch(found, none, true), { row: 1, focus: { key: "feature/a", walked: false } });
  });

  it("is none with no text until the arrows take it somewhere", () => {
    assert.deepEqual(focusInSearch(rows, none, false), { row: -1, focus: none });
  });

  it("stays on the row the arrows took it to, wherever the toggle or a read puts it, a directory too", () => {
    const was = { key: "main", walked: true };
    assert.deepEqual(focusInSearch(found, was, true), { row: 2, focus: was });
    assert.deepEqual(focusInSearch(rows, was, false), { row: 4, focus: was });
    assert.equal(focusInSearch(found, { key: "feature", walked: true }, true).row, 0);
  });

  it("goes to the first match again when its row went, and to none with no text", () => {
    const was = { key: "gone", walked: true };
    assert.deepEqual(focusInSearch(found, was, true), { row: 1, focus: { key: "feature/a", walked: false } });
    assert.deepEqual(focusInSearch(found, was, false), { row: -1, focus: none });
  });

  it("stays on none when the arrows took it past the first row", () => {
    const was = { key: null, walked: true };
    assert.deepEqual(focusInSearch(found, was, true), { row: -1, focus: was });
  });

  it("is none in a list with no match", () => {
    assert.deepEqual(focusInSearch([], none, true), { row: -1, focus: none });
  });
});

describe("the one tab stop of the list", () => {
  it("starts at the branch picked", () => {
    assert.equal(tabStopRow(rows, null, "main"), 4);
  });

  it("is where the focus was while it is in the list", () => {
    assert.equal(tabStopRow(rows, "feature/a", "main"), 2);
  });

  it("is the first row when the branch picked does not show, or the row in focus went", () => {
    assert.equal(tabStopRow(rows, null, "closed-away"), 0);
    assert.equal(tabStopRow(rows, "gone", "main"), 4);
    assert.equal(tabStopRow([], null, "main"), -1);
  });
});

/** What the pane reads: the names of the branches listed. */
const listing = (...names: string[]) => ({ kind: "listed", listed: names as readonly string[] }) as const;

/** The reads of a pane that listed every branch. */
function read(...names: string[]) {
  const reads = createPaneReads<readonly string[]>();
  reads.whole(reads.readingWhole(), listing(...names));
  return reads;
}

/** Types `text` in the search of `reads` and answers its read with `names`. */
function search(reads: ReturnType<typeof read>, text: string, ...names: string[]): void {
  reads.typed(text);
  reads.found(reads.readingSearch().ticket, listing(...names));
}

describe("what the pane lists", () => {
  it("is nothing before a read, then every branch", () => {
    assert.equal(createPaneReads().shown(), null);
    assert.deepEqual(read("main").shown(), { search: "", answer: listing("main") });
  });

  it("is what the search found, the text it was read with beside it", () => {
    const reads = read("main", "cart");
    search(reads, "car", "cart");
    assert.deepEqual(reads.shown(), { search: "car", answer: listing("cart") });
  });

  it("stays as it was while a search reads, but its rows are not to be walked until it catches up", () => {
    const reads = read("main", "cart");
    reads.typed("car");
    assert.deepEqual(reads.shown(), { search: "", answer: listing("main", "cart") });
    assert.equal(reads.caughtUp(), false);
    reads.found(reads.readingSearch().ticket, listing("cart"));
    assert.equal(reads.caughtUp(), true);
    reads.typed("cars");
    assert.equal(reads.caughtUp(), false);
  });

  it("is every branch again at once as the text is emptied, or holds spaces alone, which the core ignores", () => {
    for (const emptied of ["", "  "]) {
      const reads = read("main", "cart");
      search(reads, "car", "cart");
      reads.typed(emptied);
      assert.equal(reads.searching(), false);
      assert.deepEqual(reads.shown(), { search: "", answer: listing("main", "cart") });
      assert.equal(reads.caughtUp(), true);
    }
  });

  it("is why the branches could not be read", () => {
    const reads = createPaneReads<string>();
    reads.whole(reads.readingWhole(), { kind: "failed", error: "unreadable" });
    assert.deepEqual(reads.shown()?.answer, { kind: "failed", error: "unreadable" });
  });
});

describe("an answer that comes late", () => {
  it("is dropped once a later text overtook it, also before that text is read", () => {
    const reads = read("main", "cart");
    reads.typed("c");
    const first = reads.readingSearch();
    reads.typed("ca");
    assert.equal(reads.found(first.ticket, listing("cart")), false);
    assert.equal(reads.shown()?.search, "");
  });

  it("is dropped once the text was emptied, and does not come back as it is typed again", () => {
    const reads = read("main", "cart");
    reads.typed("c");
    const first = reads.readingSearch();
    reads.typed("");
    reads.typed("c");
    assert.equal(reads.found(first.ticket, listing("cart")), false);
  });

  it("is dropped when a later read of the same kind started", () => {
    const reads = read("main");
    const before = reads.readingWhole();
    const after = reads.readingWhole();
    assert.equal(reads.whole(after, listing("main", "new")), true);
    assert.equal(reads.whole(before, listing("main")), false);
    assert.deepEqual(reads.shown()?.answer, listing("main", "new"));
  });

  it("still lists every branch when a search was typed since it was asked for", () => {
    const reads = read("main");
    const ticket = reads.readingWhole();
    search(reads, "ne", "new");
    assert.equal(reads.whole(ticket, listing("main", "new")), true);
    assert.deepEqual(reads.shown(), { search: "ne", answer: listing("new") });
  });
});

describe("the branch picked", () => {
  const holds = (name: string) => (names: readonly string[]) => names.includes(name);

  it("is only left out when a search does not find it", () => {
    const reads = read("main", "cart");
    search(reads, "car", "cart");
    assert.equal(reads.lacks(holds("main")), false);
  });

  it("is gone once the whole list lacks it", () => {
    const reads = read("main", "cart");
    search(reads, "car", "cart");
    reads.whole(reads.readingWhole(), listing("cart"));
    assert.equal(reads.lacks(holds("main")), true);
  });

  it("is not gone while the whole list is not read, or could not be", () => {
    const reads = createPaneReads<readonly string[]>();
    assert.equal(reads.lacks(holds("main")), false);
    reads.whole(reads.readingWhole(), { kind: "failed", error: "unreadable" });
    assert.equal(reads.lacks(holds("main")), false);
  });
});

describe("the reads as the Log opens again", () => {
  it("keeps the text on the same Repository, and lists nothing until read again", () => {
    const reads = read("main", "cart");
    search(reads, "car", "cart");
    reads.open(false);
    assert.equal(reads.text(), "car");
    assert.equal(reads.shown(), null);
  });

  it("empties the text on another Repository, and drops what was asked of the one before", () => {
    const reads = read("main");
    reads.typed("ma");
    const asked = reads.readingSearch();
    const whole = reads.readingWhole();
    reads.open(true);
    assert.equal(reads.text(), "");
    assert.equal(reads.found(asked.ticket, listing("main")), false);
    assert.equal(reads.whole(whole, listing("main")), false);
    assert.equal(reads.shown(), null);
  });
});

describe("the id of an element of the tree of the pane", () => {
  const row = JSON.stringify(["local", "main"]);

  it("holds no space, which would split a list of ids as aria-describedby is one", () => {
    assert.doesNotMatch(elementId("log-branches-tree", row), /\s/);
    assert.doesNotMatch(elementId("log-branches-tree-marks", row), /\s/);
  });

  it("tells the rows apart, and each row from its marks", () => {
    assert.notEqual(elementId("log-branches-tree", row), elementId("log-branches-tree", JSON.stringify(["remote", "main"])));
    assert.notEqual(elementId("log-branches-tree", row), elementId("log-branches-tree-marks", row));
  });
});

describe("a key that moves while the search has no row to walk", () => {
  it("is the search's and does nothing, so that the first match is in focus once it comes", () => {
    for (const key of ["ArrowDown", "ArrowUp", "PageDown", "PageUp"]) {
      assert.deepEqual(searchKey(press(key), [], -1, listKey, stepOption), { do: "nothing" });
    }
  });
});
