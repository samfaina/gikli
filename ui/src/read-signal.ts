// The signal that the commits of a list are being read: whether it shows, what it says, whether the commits on screen answer an
// older question and what a screen reader is told. It shows only once a run of reads has gone on `reveal` ms, and once shown
// stays at least `hold` ms. A run lasts from a read that starts with none under way until none is: a read that overtakes another
// goes on with it, and so does what is read before the commits, so that the time counts from the user's action. No DOM and no
// clock of its own: the times come in, so the rules are tested on their own (ADR-0014).

import type { LogFilter } from "./core";
import type { ProgressTimes } from "./progress-timeline";

/** What the signal says a read reads. */
export type ReadWords = { kind: "log" } | { kind: "search"; search: string } | { kind: "branch"; branch: string } | { kind: "history" };

/** What a read asks. Two reads of the same `question` answer it with the same commits, but for what changed in the Repository. */
export interface Asked {
  question: string;
  words: ReadWords;
}

/**
 * What a read of the log with `filter` asks: another question for a search, its options, a picked branch or the merges
 * collapsed, which a search ignores. It says the search, else the branch, else that it reads the log.
 */
export function askedOfLog({ branches, text, collapsed }: LogFilter): Asked {
  const [branch] = branches;
  const words: ReadWords =
    text !== null ? { kind: "search", search: text.text } : branch !== undefined ? { kind: "branch", branch: branch.name } : { kind: "log" };
  return { question: JSON.stringify([branches, text, text === null ? collapsed : null]), words };
}

/** A read under way, as {@link ReadSignal} tells it from the others. */
export type Ticket = number;

/** What says that it reads in the middle of a card with no commits on screen. */
export type MiddleWords = "log" | "history" | "noMatchYet";

/** What is said: the words of the sign, those in the middle of the card, or "Up to date". */
export type Sentence = { words: ReadWords; old: boolean } | MiddleWords | "upToDate";

export interface ShownSignal {
  /** Whether a read is under way, however short. */
  busy: boolean;
  /** The band runs while the read goes on, and is full and still once it ended within the hold. */
  band: "running" | "full" | null;
  /** The sign at the foot of the list, over its commits. */
  sign: { words: ReadWords; old: boolean } | "upToDate" | null;
  /** The words in the middle of a card with no commits. */
  middle: MiddleWords | null;
  /** Whether the commits on screen answer another question than the read under way. */
  old: boolean;
  /** What a screen reader was told last, to hold in a live region. */
  said: Sentence | null;
  /** In how many ms what is shown changes by itself, or null when it does not. */
  nextChange: number | null;
}

export interface ReadSignal {
  /** What is read before the commits of `asked`, from `at` on. It is over once {@link dropped} or {@link failed}. */
  preparing(asked: Asked, at: number): Ticket;
  /** The commits are read for `asked` from `at` on, overtaking the read of them before. */
  reading(asked: Asked, at: number): Ticket;
  /** The read `ticket` found nothing so far and goes on: no commit is on screen. */
  searching(ticket: Ticket): void;
  /** The read `ticket` ended well at `at`, with the commits of the question `shown` on screen, or none. */
  ended(ticket: Ticket, shown: string | null, at: number): void;
  /** The read `ticket` failed at `at`. The commits on screen stay. */
  failed(ticket: Ticket, at: number): void;
  /** The read `ticket` is over with nothing of its own to tell: what it prepared is read, or nothing is. */
  dropped(ticket: Ticket, at: number): void;
  /** The list closes, or opens on something else: no read and no commits. */
  clear(): void;
  /** What shows at `at`. What it says counts as heard. */
  at(at: number): ShownSignal;
}

export function createReadSignal({ reveal, hold }: ProgressTimes): ReadSignal {
  let tickets = 0;
  /** What is read now, in the order it started: the latest says the words. */
  const pending = new Map<Ticket, Asked>();
  /** The read of the commits under way, if any. */
  let commits: Ticket | null = null;
  /** Whether that read found nothing so far. */
  let nothingYet = false;
  /** The question the commits on screen answer, or null with none on screen. */
  let shown: string | null = null;
  /** When the signal shows, or did: kept while it does, so that a read that starts meanwhile does not start it over. */
  let revealAt = 0;
  /** When the latest run ended, null while one goes on or before the first. */
  let endedAt: number | null = null;
  /** Whether the latest read of the run that ended brought commits. */
  let good = false;
  /** Whether the run said that it reads. */
  let started = false;
  let said: Sentence | null = null;

  /** Whether the signal of a run that ended still shows at `at`: never one that was not drawn. */
  const held = (at: number): boolean => good && started && endedAt !== null && at < revealAt + hold;

  function start(asked: Asked, at: number): Ticket {
    if (pending.size === 0) {
      // A new run, which says its words anew, but does not start over the signal the run before still holds.
      if (!held(at)) {
        revealAt = at + reveal;
      }
      endedAt = null;
      good = false;
      started = false;
    }
    pending.set(++tickets, asked);
    return tickets;
  }

  /** Takes the read `ticket` off those under way, and ends the run with the last of them. */
  function over(ticket: Ticket, at: number): void {
    pending.delete(ticket);
    if (commits === ticket) {
      commits = null;
      nothingYet = false;
    }
    if (pending.size === 0) {
      endedAt = at;
      if (started) {
        said = good ? "upToDate" : null;
      }
    }
  }

  return {
    preparing: start,
    reading(asked, at) {
      const ticket = start(asked, at);
      if (commits !== null) {
        pending.delete(commits);
      }
      commits = ticket;
      nothingYet = false;
      return ticket;
    },
    searching(ticket) {
      if (commits === ticket) {
        nothingYet = true;
        shown = null;
      }
    },
    ended(ticket, question, at) {
      if (pending.has(ticket)) {
        shown = question;
        good = question !== null;
        over(ticket, at);
      }
    },
    failed(ticket, at) {
      if (pending.has(ticket)) {
        good = false;
        over(ticket, at);
      }
    },
    dropped(ticket, at) {
      if (pending.has(ticket)) {
        over(ticket, at);
      }
    },
    clear() {
      pending.clear();
      commits = null;
      nothingYet = false;
      shown = null;
      endedAt = null;
      good = false;
      started = false;
      said = null;
    },
    at(at) {
      const asked = [...pending.values()].at(-1);
      const busy = asked !== undefined;
      const running = busy && at >= revealAt;
      const old = running && shown !== null && shown !== asked.question;
      const sign = running && shown !== null ? { words: asked.words, old } : null;
      const middle = running && shown === null ? (nothingYet ? "noMatchYet" : asked.words.kind === "history" ? "history" : "log") : null;
      if (running && !started) {
        started = true;
        said = middle ?? sign;
      }
      const ended = !busy && held(at);
      return {
        busy,
        band: running ? "running" : ended ? "full" : null,
        sign: sign ?? (ended ? "upToDate" : null),
        middle,
        old,
        said,
        nextChange: busy ? (running ? null : revealAt - at) : ended ? revealAt + hold - at : null,
      };
    },
  };
}
