// What decides how the list of the Branch selector answers: where the keys take the row in focus and what they do on it, and
// what the list says while it reads, while an operation runs in the Repository and when a late answer comes. The selector draws;
// this decides, with no DOM, as much of it depends on the order of asynchronous events (ADR-0014).

import type { stepOption } from "./list-step";
import type { Clock } from "./notice-folding";

/** A row of the list the keys walk: a branch or a tag, or a directory. */
export type RowKind = "branch" | "directory";

/** What a key press says, as a `KeyboardEvent` does. */
export interface ListKeyPress {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  isComposing: boolean;
}

/** What a key does in the list: take the focus to a row, -1 for none, or act on the one that has it. */
export type ListKey = { do: "focus"; row: number } | { do: "checkOut" | "toggle" | "menu"; row: number };

/** How the keys go through the options of the list of a select, as `list-step.ts` has it. */
type Step = typeof stepOption;

/**
 * What `event`, pressed in the search, does in the list of `rows`, as they show one under another, with the row `from` in focus,
 * -1 for none. `blocked` while no branch can be picked, as while an operation runs in the Repository. Null for a key that is not
 * the list's, which keeps what it does in the search. `step` is how the rows are gone through, as in the list of a select.
 */
export function listKey(event: ListKeyPress, rows: readonly RowKind[], from: number, blocked: boolean, step: Step): ListKey | null {
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
    return null;
  }
  const row = rows[from];
  if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
    return row === "branch" && !blocked ? { do: "menu", row: from } : null;
  }
  if (event.shiftKey) {
    return null;
  }
  switch (event.key) {
    case "ArrowDown":
    case "PageDown":
      return { do: "focus", row: stepped(rows, from, event.key, step) };
    case "ArrowUp":
    case "PageUp":
      // Past the first row Up goes back to none, which Page Up stops short of.
      return { do: "focus", row: from < 0 || (from === 0 && event.key === "ArrowUp") ? -1 : stepped(rows, from, event.key, step) };
    case "Enter":
      if (row === "directory") {
        return { do: "toggle", row: from };
      }
      return row === "branch" && !blocked ? { do: "checkOut", row: from } : null;
    default:
      return null;
  }
}

/** The row `key` goes to from `from`, or -1 in a list with none. */
function stepped(rows: readonly RowKind[], from: number, key: string, step: Step): number {
  const options = rows.map((label) => ({ label }));
  return step(options, from, key) ?? -1;
}

/** Where the row `was` is in `rows`, both by what tells a row from the others, or -1 when it went or none was in focus. */
export function rowAfterRedraw(rows: readonly string[], was: string | null): number {
  return was === null ? -1 : rows.indexOf(was);
}

/**
 * The rows the keys walk, of those that show: none while the list still shows another search than the one `typed`, as right after
 * typing, so that Enter never checks out a branch the user is no longer looking for.
 */
export function rowsToWalk<R>(rows: readonly R[], body: ListBody<{ search: string }>, typed: string): readonly R[] {
  return body.kind === "listed" && body.listed.search === typed ? rows : [];
}

/**
 * `found`, the branches of a group a search found, in order of whole name, as the core lists them with no directories: grouped by
 * directory, it lists the directories first.
 */
export function searchOrder<B extends { label: { name: string } }>(found: readonly B[]): B[] {
  return [...found].sort(({ label: one }, { label: other }) => (one.name < other.name ? -1 : one.name > other.name ? 1 : 0));
}

/** What the list shows of the branches: nothing yet, that it reads them, what it read, or why it could not. */
export type ListBody<L> = { kind: "empty" } | { kind: "reading" } | { kind: "listed"; listed: L } | { kind: "failed"; error: unknown };

/** How long a first read takes before the list says that it reads, and the least it goes on saying so, in ms. */
export interface ReadingTimes {
  reveal: number;
  hold: number;
}

export interface ListState<L> {
  /** The selector opens: with nothing listed, until a read answers. */
  open(): void;
  /** A read starts, which overtakes those before it: what it gives to `listed` or `failed`. */
  reading(): number;
  /** The read `ticket` listed `listed`. Dropped when a later read overtook it, or the selector closed. */
  listed(ticket: number, listed: L): void;
  /** The read `ticket` failed with `error`. Dropped as `listed` is. */
  failed(ticket: number, error: unknown): void;
  /** Saving an option failed with `error`, which the list shows. */
  optionFailed(error: unknown): void;
  /** The selector closes: what comes for it from now on is dropped. */
  close(): void;
  body(): ListBody<L>;
  /**
   * What runs in the Repository now, in words, or null for nothing: while something does, no branch can be picked. True when it
   * just ended, so the branches are to be read again.
   */
  running(what: string | null): boolean;
  /** What runs in the Repository, in words, or null. */
  runs(): string | null;
}

/** The state of the list, which calls `changed` each time what it says changes. */
export function createListState<L>(clock: Clock, times: ReadingTimes, changed: () => void): ListState<L> {
  let body: ListBody<L> = { kind: "empty" };
  let running: string | null = null;
  /** The number of the latest read. */
  let latest = 0;
  /** Gives up what waits: saying that it reads, or showing an answer held until it said so long enough. */
  let giveUp: (() => void) | null = null;
  /** When it began to say that it reads. */
  let saidAt = 0;

  function cancel(): void {
    giveUp?.();
    giveUp = null;
  }

  function show(next: ListBody<L>): void {
    cancel();
    body = next;
    changed();
  }

  /** Shows the answer `next` of a read, once it said that it reads long enough, if it did. */
  function answer(next: ListBody<L>): void {
    const left = body.kind === "reading" ? saidAt + times.hold - clock.now() : 0;
    if (left > 0) {
      cancel();
      giveUp = clock.after(left, () => show(next));
    } else {
      show(next);
    }
  }

  return {
    open() {
      latest += 1;
      cancel();
      body = { kind: "empty" };
      giveUp = clock.after(times.reveal, () => {
        saidAt = clock.now();
        show({ kind: "reading" });
      });
      changed();
    },
    reading: () => ++latest,
    listed(ticket, listed) {
      if (ticket === latest) {
        answer({ kind: "listed", listed });
      }
    },
    failed(ticket, error) {
      if (ticket === latest) {
        answer({ kind: "failed", error });
      }
    },
    optionFailed(error) {
      show({ kind: "failed", error });
    },
    close() {
      latest += 1;
      cancel();
    },
    body: () => body,
    running(what) {
      const ended = running !== null && what === null;
      if (what !== running) {
        running = what;
        changed();
      }
      return ended;
    },
    runs: () => running,
  };
}
