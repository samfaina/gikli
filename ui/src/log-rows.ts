// The commits of the Log: those the latest read brought, and those on screen, which are not the same while the log is read again,
// as the old rows stay drawn until the new ones come. What the user does to a commit they see, as opening its menu, goes by the
// ones on screen. No DOM, so what the menu answers while a read is under way is tested on its own (ADR-0014).

import type { LogRow } from "./core";

export interface LogRows<Row extends Pick<LogRow, "hash">> {
  /** The rows the latest read brought so far, newest first: none from when it starts until its first page comes. */
  readonly read: readonly Row[];
  /** The rows the list was last drawn from, newest first, which the user sees and acts on. */
  readonly onScreen: readonly Row[];
  /** The log is read again from its newest commit. What is on screen stays. */
  startOver(): void;
  /** A page of the read came. */
  add(page: readonly Row[]): void;
  /** The list was drawn from the rows read. */
  drawn(): void;
  /** The list was emptied, as the log closes or opens on another Repository. */
  clear(): void;
  /** Whether the commit `hash` is among those read. */
  hasRead(hash: string): boolean;
  /** Whether each of the commits `hashes` is on screen, in a row that `takes` accepts. */
  areOnScreen(hashes: readonly string[], takes: (row: Row) => boolean): boolean;
  /** Those of the commits `selection` on screen, newest first. */
  selected(selection: ReadonlySet<string>): string[];
}

export function createLogRows<Row extends Pick<LogRow, "hash">>(): LogRows<Row> {
  let read: readonly Row[] = [];
  let onScreen: readonly Row[] = [];

  return {
    get read() {
      return read;
    },
    get onScreen() {
      return onScreen;
    },
    startOver() {
      read = [];
    },
    add(page) {
      // A new list, as the one before may be on screen.
      read = read.concat(page);
    },
    drawn() {
      onScreen = read;
    },
    clear() {
      read = [];
      onScreen = [];
    },
    hasRead: (hash) => read.some((row) => row.hash === hash),
    areOnScreen: (hashes, takes) => hashes.every((hash) => onScreen.some((row) => row.hash === hash && takes(row))),
    selected: (selection) => onScreen.filter((row) => selection.has(row.hash)).map((row) => row.hash),
  };
}
