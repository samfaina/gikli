// Where the keys take the selection in a list: the rows of the Stashes view, and the options of the list a select opens, typed
// names among them; and where they take the focus among the items of a menu. The view, the list or the menu draws and this
// decides, with no DOM, so the rules are tested on their own (ADR-0014).

/**
 * The row `key` selects in a list of `count` rows, from the row `from` (-1 when none is selected): the next or the one before,
 * staying at the ends, or the first or the last. Null for another key, or when the list has no rows.
 */
export function stepSelection(from: number, key: string, count: number): number | null {
  if (count === 0) {
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return Math.min(from + 1, count - 1);
    case "ArrowUp":
      return Math.max(from - 1, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** Where the focus is in the tree of the stashes, the files of the one selected in it. */
export interface TreePlace {
  /** Whether it is on the stash selected or on a file of it. */
  on: "stash" | "file";
  /** The index of the stash selected, among `stashes`. */
  stash: number;
  stashes: number;
  /** The index of the file selected in it, among `files`; -1 while it has none. */
  file: number;
  files: number;
}

/** What a key does in the tree: choose a stash or a file, which takes the focus, or act on the stash. */
export type TreeMove = { stash: number } | { file: number } | "unstash" | "drop";

/** What `key` does with the focus at `place`, or null when it does nothing there. */
export function treeKey(key: string, place: TreePlace): TreeMove | null {
  if (place.on === "file") {
    if (key === "ArrowLeft") {
      return { stash: place.stash };
    }
    const file = stepSelection(place.file, key, place.files);
    return file === null ? null : { file };
  }
  switch (key) {
    case "Enter":
      return "unstash";
    case "Delete":
      return "drop";
    case "ArrowRight":
      return place.file < 0 ? null : { file: place.file };
    default: {
      const stash = stepSelection(place.stash, key, place.stashes);
      return stash === null ? null : { stash };
    }
  }
}

/**
 * The item `key` takes the focus to in a menu of `count` items, from the item `from` (-1 when the focus is on the menu itself):
 * the next or the one before, going around the ends, or the first or the last. Null for another key, or when no item takes the
 * focus.
 */
export function stepItem(from: number, key: string, count: number): number | null {
  // In a list a select or a view walks, the arrow keys stop at the ends: only past one does a menu differ.
  if (count > 0 && key === "ArrowDown" && from === count - 1) {
    return 0;
  }
  if (count > 0 && key === "ArrowUp" && from <= 0) {
    return count - 1;
  }
  return stepSelection(from, key, count);
}

/** A place in a menu whose rows hold several buttons. In a row with fewer than its column, the last button stands for it. */
export interface RowItem {
  row: number;
  column: number;
}

/**
 * The place `key` takes the focus to in a menu whose rows hold several buttons, `rows` being how many each does, from the place
 * `from` (null when the focus is on the menu itself). Up, Down, Home and End go from row to row as {@link stepItem} does and keep the
 * column, also past a row with fewer buttons. Left and Right go along the row, and stop at its ends. Null for another key, or when no
 * button takes the focus.
 */
export function stepRowItem(rows: readonly number[], from: RowItem | null, key: string): RowItem | null {
  if (key === "ArrowLeft" || key === "ArrowRight") {
    if (from === null) {
      return null;
    }
    const last = rows[from.row]! - 1;
    const to = Math.min(from.column, last) + (key === "ArrowRight" ? 1 : -1);
    return { row: from.row, column: Math.min(Math.max(to, 0), last) };
  }
  const row = stepItem(from?.row ?? -1, key, rows.length);
  return row === null ? null : { row, column: from?.column ?? 0 };
}

/** An option of a list of choices, as far as the keys care. */
export interface ListedOption {
  label: string;
  /** It shows and cannot be chosen, so the keys pass over it. */
  disabled?: boolean;
}

/** How many options PageUp and PageDown jump. */
const PAGE = 10;

/**
 * The option `key` goes to from the option `from` (-1 when none is in focus), as {@link stepSelection} does, passing over the
 * disabled ones: with none to go to that way, it stays. PageUp and PageDown jump a page of options. Null for another key, or when
 * no option can be chosen.
 */
export function stepOption(options: readonly ListedOption[], from: number, key: string): number | null {
  if (key === "PageUp" || key === "PageDown") {
    const arrow = key === "PageUp" ? "ArrowUp" : "ArrowDown";
    let to = from;
    for (let step = 0; step < PAGE; step += 1) {
      to = stepOption(options, to, arrow) ?? to;
    }
    return to < 0 ? null : to;
  }
  let at = stepSelection(from, key, options.length);
  // Past a disabled option the walk goes on the way it was going, which from an end is away from it.
  const onwards = key === "ArrowUp" || key === "End" ? "ArrowUp" : "ArrowDown";
  while (at !== null && options[at]!.disabled === true) {
    const next: number | null = stepSelection(at, onwards, options.length);
    if (next === at) {
      return options[from] !== undefined && options[from]!.disabled !== true ? from : null;
    }
    at = next;
  }
  return at;
}

/** What the user typed in a list, and when its last key was pressed, in milliseconds. */
export interface Typed {
  text: string;
  at: number;
}

/** How long after a key the next one still goes on the same name. */
const TYPING_PAUSE_MS = 1000;

/** Whether the user is still typing a name at `now`. */
export function isTyping(typed: Typed | null, now: number): boolean {
  return typed !== null && now - typed.at <= TYPING_PAUSE_MS;
}

/** What was typed once `char` follows `previous` at `now`. */
export function typeText(previous: Typed | null, char: string, now: number): Typed {
  return { text: isTyping(previous, now) ? previous!.text + char : char, at: now };
}

/**
 * The option `text` goes to from the option `from` (-1 when none is in focus): the first that starts with it, looking from `from`
 * on and around, whatever the case. One letter, typed once or again and again, goes on to the next option that starts with it, as
 * in a native select. Null when none does.
 */
export function typedOption(options: readonly ListedOption[], from: number, text: string): number | null {
  const typed = text.toLocaleLowerCase();
  const [first = ""] = typed;
  const oneLetter = [...typed].every((char) => char === first);
  const wanted = oneLetter ? first : typed;
  const start = oneLetter ? from + 1 : Math.max(from, 0);
  for (let step = 0; step < options.length; step += 1) {
    const at = (start + step) % options.length;
    const option = options[at]!;
    if (option.disabled !== true && option.label.trimStart().toLocaleLowerCase().startsWith(wanted)) {
      return at;
    }
  }
  return null;
}

/** What a key press says, as a `KeyboardEvent` does. */
export interface KeyPress {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  isComposing: boolean;
}

/**
 * What a key does on a select: opens its list, moves in the list, goes on a name being typed, chooses the option in focus, closes
 * the list, or closes it and lets the key move the focus on.
 */
export type ChoiceKey = "open" | "move" | "type" | "choose" | "close" | "leave";

/**
 * What `event` does on a select, with its list `open` or not, while the user is `typing` a name in it. Null for a key that is not
 * the select's, which keeps what it does elsewhere: Escape on a closed one, and every shortcut.
 */
export function choiceKey(event: KeyPress, open: boolean, typing: boolean): ChoiceKey | null {
  // Ctrl+Enter, Cmd+Enter on a Mac, saves a form: with the list open it chooses, or the form would be saved with the option before.
  if (open && event.key === "Enter" && !event.isComposing && (event.ctrlKey || event.metaKey)) {
    return "choose";
  }
  if (event.ctrlKey || event.metaKey || event.isComposing) {
    return null;
  }
  // By its code too: WebKitGTK reports Shift+Tab with "Unidentified" as its key.
  if (event.key === "Tab" || event.code === "Tab") {
    return open ? "leave" : null;
  }
  const vertical = event.key === "ArrowDown" || event.key === "ArrowUp";
  if (event.altKey && !vertical) {
    return null;
  }
  switch (event.key) {
    case "Escape":
      return open ? "close" : null;
    case "Enter":
      return open ? "choose" : "open";
    case " ":
      return !open ? "open" : typing ? "type" : "choose";
    case "ArrowDown":
    case "ArrowUp":
      return open ? "move" : "open";
    case "ArrowLeft":
    case "ArrowRight":
      return open ? null : "open";
    case "Home":
    case "End":
    case "PageUp":
    case "PageDown":
      return open ? "move" : null;
    default:
      // A key that writes a character is one of a name; the others are named, as F5 and Shift.
      return [...event.key].length === 1 ? "type" : null;
  }
}
