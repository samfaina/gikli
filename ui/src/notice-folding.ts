// When a notification folds into the count of the foot, and which ones the count holds. News folds once it was in view long enough
// to be read; what needs the user stays. It depends on the order of asynchronous events, so it has no DOM and is tested on its own
// (ADR-0014): `notices.ts` draws the notices and tells it what happens to them.

/** How long news stays in view before it folds. */
export const FOLD_AFTER_MS = 6000;

/** The time, and a way to do something later: `after` returns what gives it up. */
export interface Clock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

/** What keeps news from folding: the pointer or the focus on it, one of its actions while it runs, or the Branch selector over it. */
export type Hold = "pointer" | "focus" | "action" | "cover";

export interface NoticeFolding {
  /** The notification `id` came. It folds in time when it is `news`. */
  raised(id: number, news: boolean): void;
  /** The notification `id` says something else now. In view, its time starts again; folded, it stays so. */
  changed(id: number): void;
  /** The notification `id` went: dismissed, acted on, or over. */
  removed(id: number): void;
  /** Whether the notices can be seen: their tab is in view, the window is in front and no modal dialog is open. */
  inSight(seen: boolean): void;
  /** `by` came to the notice of `id`, or left it. */
  hold(id: number, by: Hold, on: boolean): void;
  /** The notifications the count holds, in the order they came. */
  folded(): number[];
  /** Folds nothing more, as when the tab closes. */
  stop(): void;
}

interface Notice {
  readonly news: boolean;
  folded: boolean;
  /** How long it has still to be seen before it folds. */
  left: number;
  readonly holds: Set<Hold>;
  /** Its time while it runs: since when, and what stops it. */
  running: { since: number; cancel: () => void } | null;
}

/** Folds the notifications in time, and calls `folds` with each one as it does. */
export function noticeFolding(clock: Clock, folds: (id: number) => void): NoticeFolding {
  const notices = new Map<number, Notice>();
  let seen = false;
  let stopped = false;

  function pause(notice: Notice): void {
    if (notice.running !== null) {
      notice.running.cancel();
      notice.left -= clock.now() - notice.running.since;
      notice.running = null;
    }
  }

  /** Runs or stops the time of `notice`, the one of `id`, as what is on it and whether it can be seen say. */
  function follow(notice: Notice, id: number): void {
    const runs = !stopped && seen && notice.news && !notice.folded && notice.holds.size === 0;
    if (!runs) {
      pause(notice);
    } else if (notice.running === null) {
      const cancel = clock.after(notice.left, () => {
        notice.running = null;
        notice.folded = true;
        folds(id);
      });
      notice.running = { since: clock.now(), cancel };
    }
  }

  return {
    raised(id, news) {
      const notice: Notice = { news, folded: false, left: FOLD_AFTER_MS, holds: new Set(), running: null };
      notices.set(id, notice);
      follow(notice, id);
    },
    changed(id) {
      const notice = notices.get(id);
      if (notice !== undefined) {
        pause(notice);
        notice.left = FOLD_AFTER_MS;
        follow(notice, id);
      }
    },
    removed(id) {
      const notice = notices.get(id);
      if (notice !== undefined) {
        pause(notice);
        notices.delete(id);
      }
    },
    inSight(now) {
      seen = now;
      notices.forEach(follow);
    },
    hold(id, by, on) {
      const notice = notices.get(id);
      if (notice !== undefined) {
        if (on) {
          notice.holds.add(by);
        } else {
          notice.holds.delete(by);
        }
        follow(notice, id);
      }
    },
    folded: () => [...notices].filter(([, { folded }]) => folded).map(([id]) => id),
    stop() {
      stopped = true;
      notices.forEach(follow);
    },
  };
}
