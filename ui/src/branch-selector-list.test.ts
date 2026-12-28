// Tests of how the list of the Branch selector answers: where the keys take the row in focus and what they do on it, and what
// the list says and allows while it reads, while an operation runs and when a late answer comes (#544).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createListState, listKey, rowAfterRedraw, rowsToWalk, searchOrder, type ListKeyPress, type ListState, type RowKind } from "./branch-selector-list.ts";
import { stepOption } from "./list-step.ts";

/** What the press does, going through the rows as the list of a select does. */
const keyed = (event: ListKeyPress, list: readonly RowKind[], from: number, blocked: boolean) =>
  listKey(event, list, from, blocked, stepOption);

/** A press of `key`, with no modifier but those given. */
function press(key: string, held: Partial<ListKeyPress> = {}): ListKeyPress {
  return { key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, ...held };
}

/** A directory and its two branches, then a branch beside it. */
const rows: RowKind[] = ["directory", "branch", "branch", "branch"];

/** The row `key` takes the focus to from `from`, in a list of `rows`. */
function focused(key: string, from: number, list: RowKind[] = rows): number | undefined {
  const done = keyed(press(key), list, from, false);
  return done?.do === "focus" ? done.row : undefined;
}

describe("where the keys take the row in focus", () => {
  it("goes to the first row with the first Down, a directory included", () => {
    assert.equal(focused("ArrowDown", -1), 0);
  });

  it("walks the directories and the branches, and stays on the last row", () => {
    assert.equal(focused("ArrowDown", 0), 1);
    assert.equal(focused("ArrowUp", 2), 1);
    assert.equal(focused("ArrowDown", 3), 3);
  });

  it("goes back to no row with Up from the first one, and stays with none", () => {
    assert.equal(focused("ArrowUp", 0), -1);
    assert.equal(focused("ArrowUp", -1), -1);
  });

  it("jumps a page with Page Down and Page Up, stopping at the ends", () => {
    const long: RowKind[] = Array.from({ length: 30 }, () => "branch");
    assert.equal(focused("PageDown", 0, long), 10);
    assert.equal(focused("PageDown", 25, long), 29);
    assert.equal(focused("PageUp", 25, long), 15);
    assert.equal(focused("PageUp", 4, long), 0);
    assert.equal(focused("PageUp", -1, long), -1);
  });

  it("stays with no row in a list with none", () => {
    assert.equal(focused("ArrowDown", -1, []), -1);
  });

  it("leaves the keys of the text to the search", () => {
    for (const key of ["Home", "End", "ArrowLeft", "ArrowRight", "a", "Backspace", "Tab", "Escape"]) {
      assert.equal(keyed(press(key), rows, 1, false), null, key);
    }
    for (const held of ["shiftKey", "ctrlKey", "altKey", "metaKey", "isComposing"] as const) {
      assert.equal(keyed(press("ArrowDown", { [held]: true }), rows, 1, false), null, held);
    }
  });
});

describe("what Enter does", () => {
  it("checks out the branch in focus", () => {
    assert.deepEqual(keyed(press("Enter"), rows, 1, false), { do: "checkOut", row: 1 });
  });

  it("opens or closes the directory in focus, also while an operation runs", () => {
    assert.deepEqual(keyed(press("Enter"), rows, 0, false), { do: "toggle", row: 0 });
    assert.deepEqual(keyed(press("Enter"), rows, 0, true), { do: "toggle", row: 0 });
  });

  it("does nothing with no row in focus, nor while its composition goes on", () => {
    assert.equal(keyed(press("Enter"), rows, -1, false), null);
    assert.equal(keyed(press("Enter", { isComposing: true }), rows, 1, false), null);
  });

  it("checks nothing out while an operation runs in the Repository", () => {
    assert.equal(keyed(press("Enter"), rows, 1, true), null);
  });
});

describe("the keys of the menu of a branch", () => {
  it("opens the menu of the branch in focus with Shift+F10 and the context menu key", () => {
    assert.deepEqual(keyed(press("F10", { shiftKey: true }), rows, 2, false), { do: "menu", row: 2 });
    assert.deepEqual(keyed(press("ContextMenu"), rows, 2, false), { do: "menu", row: 2 });
  });

  it("opens none on a directory, with no row in focus, or while an operation runs", () => {
    assert.equal(keyed(press("ContextMenu"), rows, 0, false), null);
    assert.equal(keyed(press("ContextMenu"), rows, -1, false), null);
    assert.equal(keyed(press("ContextMenu"), rows, 2, true), null);
    assert.equal(keyed(press("F10"), rows, 2, false), null);
  });
});

describe("the row in focus once the list is drawn again", () => {
  it("stays on the same row, wherever it is now", () => {
    assert.equal(rowAfterRedraw(["a", "b", "c"], "c"), 2);
  });

  it("is none when the row went, or none was in focus", () => {
    assert.equal(rowAfterRedraw(["a", "b"], "c"), -1);
    assert.equal(rowAfterRedraw(["a", "b"], null), -1);
  });
});

describe("the order of what a search finds", () => {
  const named = (name: string) => ({ label: { name } });

  it("is by whole name, as with no directories, though the core lists directories first", () => {
    const found = [named("feature/b-x"), named("feature/x"), named("Zeta-x"), named("alpha-x")];
    assert.deepEqual(
      searchOrder(found).map((branch) => branch.label.name),
      ["Zeta-x", "alpha-x", "feature/b-x", "feature/x"],
    );
  });
});

/** A list with a clock the test moves, opened, and how many times it said it changed. */
function list(): { state: ListState<string>; pass: (ms: number) => void; drawn: () => number } {
  let now = 0;
  let drawn = 0;
  let timers: { at: number; run: () => void }[] = [];
  const state = createListState<string>(
    {
      now: () => now,
      after: (ms, run) => {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return () => {
          timers = timers.filter((other) => other !== timer);
        };
      },
    },
    { reveal: 400, hold: 600 },
    () => (drawn += 1),
  );
  const pass = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter(({ at }) => at <= end).sort((first, second) => first.at - second.at)[0];
      if (next === undefined) {
        break;
      }
      timers = timers.filter((other) => other !== next);
      now = Math.max(now, next.at);
      next.run();
    }
    now = end;
  };
  state.open();
  return { state, pass, drawn: () => drawn };
}

describe("what the list says while it reads", () => {
  it("says nothing of a read that ends before 400 ms", () => {
    const { state, pass } = list();
    const read = state.reading();
    pass(399);
    assert.deepEqual(state.body(), { kind: "empty" });
    state.listed(read, "branches");
    assert.deepEqual(state.body(), { kind: "listed", listed: "branches" });
    pass(60_000);
    assert.deepEqual(state.body(), { kind: "listed", listed: "branches" });
  });

  it("says that it reads after 400 ms, and for 600 ms at least", () => {
    const { state, pass } = list();
    const read = state.reading();
    pass(400);
    assert.deepEqual(state.body(), { kind: "reading" });
    state.listed(read, "branches");
    pass(599);
    assert.deepEqual(state.body(), { kind: "reading" });
    pass(1);
    assert.deepEqual(state.body(), { kind: "listed", listed: "branches" });
  });

  it("shows at once an answer that comes once it said so for long enough", () => {
    const { state, pass } = list();
    const read = state.reading();
    pass(5000);
    state.listed(read, "branches");
    assert.deepEqual(state.body(), { kind: "listed", listed: "branches" });
  });

  it("goes on showing what it listed while a search reads", () => {
    const { state, pass } = list();
    state.listed(state.reading(), "all");
    state.reading();
    pass(5000);
    assert.deepEqual(state.body(), { kind: "listed", listed: "all" });
  });

  it("says why the branches could not be read, or an option saved", () => {
    const { state } = list();
    state.failed(state.reading(), "unreadable");
    assert.deepEqual(state.body(), { kind: "failed", error: "unreadable" });
    state.listed(state.reading(), "branches");
    state.optionFailed("not saved");
    assert.deepEqual(state.body(), { kind: "failed", error: "not saved" });
  });
});

describe("when a late answer comes", () => {
  it("drops the one a later read overtook", () => {
    const { state } = list();
    const first = state.reading();
    const second = state.reading();
    state.listed(second, "found");
    state.listed(first, "all");
    state.failed(first, "unreadable");
    assert.deepEqual(state.body(), { kind: "listed", listed: "found" });
  });

  it("shows only the last of those held while it still says that it reads", () => {
    const { state, pass } = list();
    const first = state.reading();
    pass(400);
    state.listed(first, "all");
    const second = state.reading();
    state.listed(second, "found");
    pass(600);
    assert.deepEqual(state.body(), { kind: "listed", listed: "found" });
  });

  it("drops what comes once closed, and starts over when opened again", () => {
    const { state, pass, drawn } = list();
    const read = state.reading();
    state.close();
    const before = drawn();
    state.listed(read, "branches");
    pass(60_000);
    assert.equal(drawn(), before);
    state.open();
    state.listed(read, "branches");
    assert.deepEqual(state.body(), { kind: "empty" });
  });
});

describe("while an operation runs in the Repository", () => {
  it("says what runs, and nothing once it ends, when the branches are to be read again", () => {
    const { state } = list();
    assert.equal(state.running("Checking out main"), false);
    assert.equal(state.runs(), "Checking out main");
    assert.equal(state.running("Merging main"), false);
    assert.equal(state.running(null), true);
    assert.equal(state.runs(), null);
    assert.equal(state.running(null), false);
  });

  it("still lists what a search finds", () => {
    const { state } = list();
    state.running("Checking out main");
    state.listed(state.reading(), "found");
    assert.deepEqual(state.body(), { kind: "listed", listed: "found" });
  });

  it("says it changed only when what runs does", () => {
    const { state, drawn } = list();
    const before = drawn();
    state.running("Checking out main");
    state.running("Checking out main");
    assert.equal(drawn(), before + 1);
  });
});

describe("the rows the keys walk while the list catches up with the search", () => {
  const listed = (search: string) => ({ kind: "listed", listed: { search } }) as const;

  it("are those that show, once the list shows the search typed", () => {
    assert.deepEqual(rowsToWalk(rows, listed("main"), "main"), rows);
  });

  it("are none while the list still shows another search, so Enter checks out no branch of it", () => {
    const walked = rowsToWalk(rows, listed(""), "main");
    assert.equal(keyed(press("Enter"), walked, -1, false), null);
    assert.deepEqual(keyed(press("ArrowDown"), walked, -1, false), { do: "focus", row: -1 });
  });

  it("are none before the first answer", () => {
    assert.deepEqual(rowsToWalk(rows, { kind: "reading" }, ""), []);
  });
});
