// What decides how the list of the Branches pane answers: what the keys do in its search and in the list, which row is in focus
// as the text, the toggle or a read changes what it lists, whether the branch picked is gone or only left out, and what comes of an
// answer that comes late. The pane draws; this decides, with no DOM, as much of it depends on the order of asynchronous events
// (ADR-0014). What is the same as in the list of the Branch selector is that of `branch-selector-list.ts`, which the pane gives
// it, as these modules import only types.

import type { ListKeyPress, listKey } from "./branch-selector-list";
import type { stepOption } from "./list-step";

/** A row of the list the keys walk: All branches, a branch, or a directory, which is `open` or not. */
export interface PaneRow {
  /** What tells the row from the others, as the list is drawn again. */
  key: string;
  kind: "all" | "branch" | "directory";
  open?: boolean;
}

/** How the keys go through the options of the list of a select, as `list-step.ts` has it. */
type Step = typeof stepOption;

/**
 * What a key does in the search: take the focus to a row, -1 for none, act on the one that has it, or nothing, being the
 * search's all the same.
 */
export type SearchKey = { do: "focus" | "pick" | "toggle"; row: number } | { do: "nothing" };

/**
 * What `event`, pressed in the search, does in the list of `rows`, with the row `from` in focus, -1 for none: what it does in the
 * search of the Branch selector, as `listKey` says, but that Enter picks, and that a branch has no menu here. Null for a key that
 * keeps what it does in the search.
 */
export function searchKey(event: ListKeyPress, rows: readonly PaneRow[], from: number, list: typeof listKey, step: Step): SearchKey | null {
  const kinds = rows.map(({ kind }) => (kind === "directory" ? "directory" : "branch"));
  const done = list(event, kinds, from, false, step);
  if (done === null || done.do === "menu") {
    return null;
  }
  // No row to walk, as before the answer to the text comes: taken, a move would leave the first match out of focus.
  if (done.do === "focus" && rows.length === 0) {
    return { do: "nothing" };
  }
  return { do: done.do === "checkOut" ? "pick" : done.do, row: done.row };
}

/** What a key does in the list: what it does in the search, or go on there with what it types. */
export type TreeKey = SearchKey | { do: "search" };

/** What `event` does on the row `from` of `rows`, which has the focus itself. Null for a key that is not the list's. */
export function treeKey(event: ListKeyPress, rows: readonly PaneRow[], from: number, step: Step): TreeKey | null {
  const { key, ctrlKey, altKey, metaKey, shiftKey, isComposing } = event;
  // AltGr, which types characters such as # and @ on some keyboards, reads as Ctrl and Alt together.
  const character = [...key].length === 1;
  const shortcut = metaKey || ((ctrlKey || altKey) && !(ctrlKey && altKey && character));
  const row = rows[from];
  if (shortcut || isComposing || row === undefined) {
    return null;
  }
  if ((character && key !== " ") || key === "Backspace" || key === "Dead") {
    return { do: "search" };
  }
  if (shiftKey || ctrlKey || altKey) {
    return null;
  }
  const act: TreeKey = { do: row.kind === "directory" ? "toggle" : "pick", row: from };
  switch (key) {
    case "ArrowDown":
    case "ArrowUp":
    case "PageDown":
    case "PageUp":
    case "Home":
    case "End":
      return { do: "focus", row: step(rows.map(({ key: label }) => ({ label })), from, key) ?? from };
    case "Enter":
    case " ":
      return act;
    case "ArrowLeft":
      return row.kind === "directory" && row.open === true ? act : null;
    case "ArrowRight":
      return row.kind === "directory" && row.open === false ? act : null;
    default:
      return null;
  }
}

/** Whether `event`, pressed anywhere in the pane while its search holds `text`, empties it. With no text it is not the pane's. */
export function escapeEmpties(event: ListKeyPress, text: string): boolean {
  return event.key === "Escape" && !event.isComposing && text !== "";
}

/** The row in focus of the search, by what tells it from the others, or null for none, and whether the arrows took it there. */
export interface SearchFocus {
  key: string | null;
  walked: boolean;
}

/** The focus before any arrow key, as each letter typed in the search leaves it. */
export const NO_FOCUS: SearchFocus = { key: null, walked: false };

/**
 * Where the row in focus of the search is in `rows`, -1 for none, and what it is from then on. It stays on its row while that
 * shows. Otherwise it is the first match while the pane is `searching`, so that Enter picks it, and none with no text, or once the
 * arrows took it past the first row.
 */
export function focusInSearch(rows: readonly PaneRow[], was: SearchFocus, searching: boolean): { row: number; focus: SearchFocus } {
  const stayed = was.key === null ? -1 : rows.findIndex(({ key }) => key === was.key);
  if (stayed >= 0) {
    return { row: stayed, focus: was };
  }
  if (!searching || (was.walked && was.key === null)) {
    return { row: -1, focus: searching ? was : NO_FOCUS };
  }
  const match = rows.findIndex(({ kind }) => kind === "branch");
  return { row: match, focus: { key: rows[match]?.key ?? null, walked: false } };
}

/**
 * Which row of `rows` the Tab key reaches the list at, -1 in a list with none: where the focus was while it has been in the list,
 * `focused`, or else the branch `picked`, or else the first row.
 */
export function tabStopRow(rows: readonly PaneRow[], focused: string | null, picked: string): number {
  const at = (wanted: string | null): number => rows.findIndex(({ key }) => key === wanted);
  const found = at(focused) >= 0 ? at(focused) : at(picked);
  return found >= 0 ? found : rows.length > 0 ? 0 : -1;
}

/** What a read of the branches answered: what it listed, or why it could not. */
export type PaneAnswer<L> = { kind: "listed"; listed: L } | { kind: "failed"; error: unknown };

/**
 * The reads of the pane: of the whole list, which alone says what branches there are, and of what its search finds. Each
 * overtakes only those of its own kind.
 */
export interface PaneReads<L> {
  /** The Log opens: nothing listed until read. The text is kept, but on `another` Repository. */
  open(another: boolean): void;
  /** The search holds `text`. */
  typed(text: string): void;
  text(): string;
  /** Whether the text is a search: the core ignores the spaces around it. */
  searching(): boolean;
  /** A read of the whole list starts: what it gives to `whole`. */
  readingWhole(): number;
  /** The read `ticket` of the whole list answered. False when it was overtaken, and dropped. */
  whole(ticket: number, answer: PaneAnswer<L>): boolean;
  /** A read of what `search` finds starts, the text there is: what it gives to `found`. */
  readingSearch(): { ticket: number; search: string };
  /** The read `ticket` of a search answered. False when a later read or text overtook it, and dropped. */
  found(ticket: number, answer: PaneAnswer<L>): boolean;
  /**
   * What the pane lists now, and the search it was read with, "" for the whole list: what a search found, once one answered
   * since the text was last empty, or else the whole list. Null before any.
   */
  shown(): { search: string; answer: PaneAnswer<L> } | null;
  /** Whether what shows answers the text there is, so that its rows may be walked. */
  caughtUp(): boolean;
  /** Whether the whole list, once read, lacks what `holds` looks for: a branch a search only leaves out is not gone. */
  lacks(holds: (listed: L) => boolean): boolean;
}

export function createPaneReads<L>(): PaneReads<L> {
  let text = "";
  let every: PaneAnswer<L> | null = null;
  let found: { search: string; answer: PaneAnswer<L> } | null = null;
  /** The number of the latest read of each kind. */
  let latestWhole = 0;
  let latestSearch = 0;
  /** The text the latest read of a search was asked with. */
  let asked = "";

  const searching = (): boolean => text.trim() !== "";
  const forgetFound = (): void => {
    latestSearch += 1;
    found = null;
  };

  return {
    open(another) {
      latestWhole += 1;
      every = null;
      forgetFound();
      if (another) {
        text = "";
      }
    },
    typed(next) {
      text = next;
      if (!searching()) {
        forgetFound();
      }
    },
    text: () => text,
    searching,
    readingWhole: () => ++latestWhole,
    whole(ticket, answer) {
      if (ticket !== latestWhole) {
        return false;
      }
      every = answer;
      return true;
    },
    readingSearch() {
      asked = text;
      return { ticket: ++latestSearch, search: asked };
    },
    found(ticket, answer) {
      if (ticket !== latestSearch || asked !== text) {
        return false;
      }
      found = { search: asked, answer };
      return true;
    },
    shown: () => (searching() && found !== null ? found : every === null ? null : { search: "", answer: every }),
    caughtUp: () => !searching() || found?.search === text,
    lacks: (holds) => every?.kind === "listed" && !holds(every.listed),
  };
}

/**
 * The id of an element of the tree, `key` within `prefix`, with no space in either: a space would split it in the lists of ids
 * that `aria-describedby` and the like are.
 */
export function elementId(prefix: string, key: string): string {
  return `${prefix}-${key.replace(/\s/g, "_")}`;
}
