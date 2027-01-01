// The commits of the Log: those the latest read brought, and those on screen, which are not the same while the log is read again,
// as the rows of the read before stay until the first page of the new one comes, and after one that failed. What the user sees and
// does, as drawing the list, selecting among the commits or opening their menu, goes by the ones on screen. For the same question,
// the first commit in view keeps its place as the new rows come. No DOM, so that is tested on its own (ADR-0014).

import type { LogFilter, LogRow } from "./core";

export interface LogRows<Row extends Pick<LogRow, "hash">> {
  /** The rows the latest read brought, newest first: none from when it starts until its first page comes. */
  readonly read: readonly Row[];
  /** The rows the list draws, newest first, which the user sees, selects among and acts on. */
  readonly onScreen: readonly Row[];
  /** The log is read again from its newest commit. What is on screen stays. */
  startOver(): void;
  /** A page of the read of `question` came: its first replaces what is on screen, and each later one goes after it. */
  add(page: readonly Row[], question?: string): void;
  /** The list was emptied, as the log closes or opens on another Repository. */
  clear(): void;
  /** Whether the commit `hash` is among those read. */
  hasRead(hash: string): boolean;
  /** Whether each of the commits `hashes` is on screen, in a row that `takes` accepts. */
  areOnScreen(hashes: readonly string[], takes: (row: Row) => boolean): boolean;
  /** Those of the commits `selection` on screen, newest first. */
  selected(selection: ReadonlySet<string>): string[];
  /**
   * The commits in view of a list of `view` that a new read of `question` keeps its place by, the first first: none for a list at
   * its top, which stays there, and none for another question than the rows on screen answer, whose list goes to its top.
   */
  inView(question: string, view: ViewOfList): string[];
}

/** How far a list is scrolled, how high it is and how high each of its rows is, in pixels. */
export interface ViewOfList {
  scrolled: number;
  height: number;
  rowHeight: number;
}

/** What `filter` asks of the log: its search and its branches. The merges it collapses ask nothing else of it. */
export function questionOf(filter: Pick<LogFilter, "branches" | "text">): string {
  return JSON.stringify([filter.branches, filter.text]);
}

export function createLogRows<Row extends Pick<LogRow, "hash">>(): LogRows<Row> {
  let read: readonly Row[] = [];
  let onScreen: readonly Row[] = [];
  /** The question the rows on screen answer. */
  let answered = "";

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
    add(page, question = "") {
      // With nothing read yet, this is the first page of its read, which replaces the rows on screen.
      read = read.concat(page);
      onScreen = read;
      answered = question;
    },
    clear() {
      read = [];
      onScreen = [];
    },
    hasRead: (hash) => read.some((row) => row.hash === hash),
    areOnScreen: (hashes, takes) => hashes.every((hash) => onScreen.some((row) => row.hash === hash && takes(row))),
    selected: (selection) => onScreen.filter((row) => selection.has(row.hash)).map((row) => row.hash),
    inView(question, { scrolled, height, rowHeight }) {
      if (question !== answered || scrolled <= 0) {
        return [];
      }
      const first = Math.floor(scrolled / rowHeight);
      return onScreen.slice(first, first + Math.ceil(height / rowHeight)).map((row) => row.hash);
    },
  };
}

/** A commit of the list, and how far below its top it goes, in pixels. */
export interface KeptCommit {
  hash: string;
  offset: number;
}

/** A page of a read of the log: its rows, and the cursor the read goes on with, null at its end. */
export interface ReadPage<Row, Cursor> {
  rows: readonly Row[];
  next: Cursor | null;
}

/** Where a list keeps its place: the commits that could keep it, the one that does first, and how far below the top it is. */
export interface Place {
  hashes: readonly string[];
  offset: number;
}

/** A new read of the log, and what keeping its place asks of it. */
export interface ReadToPlace<Row, Cursor, Page extends ReadPage<Row, Cursor> = ReadPage<Row, Cursor>> {
  /** Reads the first page, with null, or the one at `after`. Rejects with a failure from the core. */
  page(after: Cursor | null): Promise<Page>;
  /** The place of the list now: it has no commit when the list goes to its top, or stays there. */
  place(): Place;
  /** Whether the new read cannot show the commit `hash`, as the core says. Rejects with a failure. */
  isGone(hash: string): Promise<boolean>;
  /** Whether another read, or a close, overtook this one. */
  overtaken(): boolean;
}

/**
 * Reads the pages a new read needs before its rows replace those on screen, in one step: its first, and as many more as it takes to
 * have the commit that keeps the place. Resolves to their rows, the last page, and that commit with where it goes, or null for the
 * top of the list. A commit the read cannot show gives its place to the next one in view. Once overtaken it reads no further, and
 * the cursor of the last page is the caller's to end.
 */
export async function readToPlace<Row extends Pick<LogRow, "hash">, Cursor, Page extends ReadPage<Row, Cursor>>(
  read: ReadToPlace<Row, Cursor, Page>,
): Promise<{ rows: readonly Row[]; last: Page; place: KeptCommit | null }> {
  let last = await read.page(null);
  let rows = last.rows;
  /** Whether the read cannot show each commit asked about. */
  const gone = new Map<string, boolean>();
  while (!read.overtaken()) {
    const { hashes, offset } = read.place();
    const hash = hashes.find((found) => gone.get(found) !== true);
    if (hash === undefined) {
      break;
    }
    if (rows.some((row) => row.hash === hash)) {
      return { rows, last, place: { hash, offset } };
    }
    if (last.next === null) {
      gone.set(hash, true);
    } else if (!gone.has(hash)) {
      // Asked first, so that a commit that cannot come is not looked for through the whole history. With one gone already, as
      // after a rebase, many may be, and the rest of those in view are asked about at once.
      const asked = [...gone.values()].includes(true)
        ? hashes.filter((found) => !gone.has(found) && !rows.some((row) => row.hash === found))
        : [hash];
      const answers = await Promise.all(asked.map(async (found) => [found, await read.isGone(found)] as const));
      answers.forEach(([found, isGone]) => gone.set(found, isGone));
    } else {
      last = await read.page(last.next);
      rows = rows.concat(last.rows);
    }
  }
  return { rows, last, place: null };
}

/** The reads of the log, as looking for a commit further down goes through them. */
export interface ReadsOfLog {
  /** Where the commit sought is among those read, or -1. */
  index(): number;
  /** The read under way, or else that of the next page, which this starts; null when there is nothing left to read. */
  read(): Promise<boolean> | null;
  /** How many reads started, which tells one that another overtook from one that failed. */
  started(): number;
  /** What the log is asked now, its search and branches, or null once it closed or shows another Repository. */
  asked(): string | null;
}

/**
 * Reads the log on until the commit sought comes, and resolves to where it is, or -1: when none is left to read, a read
 * failed, or the log is asked something else, whose list is not to move for a commit looked for before. A read that another
 * of the same question overtook, as a refresh does, is waited out with that one.
 */
export async function findInReads(reads: ReadsOfLog): Promise<number> {
  const asked = reads.asked();
  for (;;) {
    if (reads.asked() !== asked) {
      return -1;
    }
    const index = reads.index();
    if (index >= 0) {
      return index;
    }
    const read = reads.read();
    if (read === null) {
      return -1;
    }
    const started = reads.started();
    if (!(await read) && reads.started() === started) {
      return -1;
    }
  }
}

/** A Go to a commit the filtered log reaches, as the log stands while it goes there. */
export interface SoughtToSelect {
  /** Whether a read is under way. */
  reading(): boolean;
  /** Reads the log on until the commit comes, as {@link findInReads} does. */
  find(): Promise<number>;
  /** Whether the log is asked something else by now. */
  left(): boolean;
  /** Selects the commit and scrolls to it. Resolves to whether the log shows it. */
  select(): Promise<boolean>;
  /** Whether the commits on screen are those of a read before, after one that failed. */
  unread(): boolean;
}

/**
 * Selects the commit once the read under way brought it: the read of another search or branch takes the list to its top, so
 * a commit selected among the rows before it could end out of view. Resolves to what came of it: `unread` when a read that
 * failed leaves it unknown, which the error of that read says already.
 */
export async function goToOnceRead(sought: SoughtToSelect): Promise<"selected" | "not shown" | "unread" | "left"> {
  if (sought.reading()) {
    await sought.find();
    if (sought.left()) {
      return "left";
    }
  }
  if (await sought.select()) {
    return "selected";
  }
  return sought.unread() ? "unread" : "not shown";
}
