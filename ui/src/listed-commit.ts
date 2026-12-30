// A row of a list of commits, as the push dialog lists those a push would send, the unmerged
// commits view those a deleted branch took away and the file history the revisions of a file.
// Each list makes its own row; this fills it.

import type { ListedCommit } from "./core";
import { SHORT_HASH_LENGTH } from "./log-details";

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });

/** December 28 at 10:48 and at 22:48: two digits in every field, so as wide as a date of the locale gets, in the morning and after noon. */
const WIDEST_DATES = [10, 22].map((hour) => dates.format(new Date(2028, 11, 28, hour, 48))).join("\n");

/** The date of a commit, made `committedAt` seconds after 1970, as a row of a list of commits says it. */
export function commitDate(committedAt: number): string {
  return dates.format(new Date(committedAt * 1000));
}

/** Gives `date`, the date cell of a commit row, what keeps its column wide enough for every date of the locale (styles.css). */
export function keepRoomForDates(date: HTMLElement): HTMLElement {
  date.dataset.widest = WIDEST_DATES;
  return date;
}

/** What a commit row shows of a commit: a listed commit, or a revision of the file history. */
export type CommitRowFields = Pick<ListedCommit, "hash" | "subject" | "author" | "committedAt">;

/**
 * Fills `row` with the hash, subject, author and date cells of `commit`, and returns the subject
 * cell for the caller to mark or to put a cell of its own after.
 */
export function fillCommitRow(row: HTMLElement, commit: CommitRowFields): HTMLElement {
  const subject = cell("log-subject", commit.subject);
  row.append(
    cell("log-hash", commit.hash.slice(0, SHORT_HASH_LENGTH), commit.hash),
    subject,
    cell("log-author", commit.author),
    keepRoomForDates(cell("log-date", commitDate(commit.committedAt))),
  );
  return subject;
}

/** A cell showing `text`, and all of `full` as its tooltip. */
export function cell(className: string, text: string, full = text): HTMLElement {
  const made = document.createElement("span");
  made.className = className;
  made.textContent = text;
  made.title = full;
  return made;
}
