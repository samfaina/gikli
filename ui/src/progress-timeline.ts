// When the progress of a long operation shows, how long it stays and what it says meanwhile, and the bar of several together.
// An operation shows only once it has run `reveal` ms, and once shown it stays at least `hold` ms: one that ends sooner shows
// nothing, and one that ends within the hold says how it ended for the time that is left. No DOM and no clock of its own: the
// times come in, so the rules are tested on their own (ADR-0014).

import type { Clock } from "./notice-folding";

/** What a shown operation says it does: it runs, or it ended, or the user cancelled it, within its hold. */
export type ProgressPhase = "running" | "ended" | "cancelled";

/** An operation whose progress shows. */
export interface ShownProgress {
  id: number;
  phase: ProgressPhase;
}

export interface ProgressTimeline {
  /** The operation `id` started at `at`. Started again under the same id, it starts over. */
  started(id: number, at: number): void;
  /** The operation `id` ended at `at`, `cancelled` when the user pressed its Cancel. One that does not run is ignored. */
  ended(id: number, at: number, cancelled: boolean): void;
  /** The operations whose progress shows at `at`, in the order they started. */
  shown(at: number): ShownProgress[];
  /** Whether the operation `id` runs and has shown by `at`, as the marker of its tab asks. */
  isRevealed(id: number, at: number): boolean;
  /** How many ms from `at` until what `shown` returns changes by itself, or null when it does not. */
  nextChange(at: number): number | null;
}

/** How long each of the two waits lasts, in ms: before an operation shows, and the least it stays shown. A function gives them anew each time an operation starts. */
export interface ProgressTimes {
  reveal: number;
  hold: number;
}

interface Entry {
  startedAt: number;
  /** The waits it started with, so that a change of them does not move what already runs. */
  times: ProgressTimes;
  /** When it ended, with whether the user cancelled it; undefined while it runs. */
  end?: { at: number; cancelled: boolean };
}

export function createProgressTimeline(times: ProgressTimes | (() => ProgressTimes)): ProgressTimeline {
  /** The operations that may still show, by id, in the order they started. */
  const entries = new Map<number, Entry>();

  /** When the entry shows, and when its hold is over. */
  const revealedAt = ({ startedAt, times: { reveal } }: Entry): number => startedAt + reveal;
  const heldUntil = (entry: Entry): number => revealedAt(entry) + entry.times.hold;

  /** Whether the entry shows at `at`, and as what; null when it does not. */
  function phaseAt(entry: Entry, at: number): ProgressPhase | null {
    if (at < revealedAt(entry)) {
      return null;
    }
    if (entry.end === undefined) {
      return "running";
    }
    return at < heldUntil(entry) ? (entry.end.cancelled ? "cancelled" : "ended") : null;
  }

  /** Forgets what will never show again, so the entries of a long session do not pile up. */
  function forget(at: number): void {
    for (const [id, entry] of entries) {
      if (entry.end !== undefined && (entry.end.at < revealedAt(entry) || at >= heldUntil(entry))) {
        entries.delete(id);
      }
    }
  }

  return {
    started(id, at) {
      entries.delete(id);
      entries.set(id, { startedAt: at, times: typeof times === "function" ? times() : times });
      forget(at);
    },
    ended(id, at, cancelled) {
      const entry = entries.get(id);
      if (entry !== undefined && entry.end === undefined) {
        entry.end = { at, cancelled };
      }
      forget(at);
    },
    shown(at) {
      forget(at);
      const shown: ShownProgress[] = [];
      for (const [id, entry] of entries) {
        const phase = phaseAt(entry, at);
        if (phase !== null) {
          shown.push({ id, phase });
        }
      }
      return shown;
    },
    isRevealed(id, at) {
      const entry = entries.get(id);
      return entry !== undefined && phaseAt(entry, at) === "running";
    },
    nextChange(at) {
      let next: number | null = null;
      for (const entry of entries.values()) {
        let change: number | null = null;
        if (at < revealedAt(entry)) {
          change = revealedAt(entry);
        } else if (entry.end !== undefined && at < heldUntil(entry)) {
          change = heldUntil(entry);
        }
        if (change !== null && (next === null || change - at < next)) {
          next = change - at;
        }
      }
      return next;
    },
  };
}

/**
 * Keeps what `draw` draws in step with `timeline`. Returns what draws it now, and again each time what shows changes by itself: call
 * it whenever anything else changed.
 */
export function followTimeline(timeline: Pick<ProgressTimeline, "nextChange">, clock: Clock, draw: () => void): () => void {
  /** Gives up the draw to come, while there is one. */
  let giveUp: (() => void) | null = null;
  return function redraw() {
    giveUp?.();
    // Before drawing, which takes a while: an operation that shows or leaves meanwhile may be drawn as it was, in one slot or in all,
    // and the timeline may have forgotten it by the end.
    const next = timeline.nextChange(clock.now());
    // A moment after, so that a timer that fires early does not find the time still to come.
    giveUp = next === null ? null : clock.after(next + 1, redraw);
    draw();
  };
}

/**
 * The value of the one bar of several operations: the average of their percents, rounded, while each reports one; null, which
 * makes the bar indeterminate, when one reports none or there is none to average.
 */
export function summaryBar(progress: ({ percent: number } | null)[]): number | null {
  if (progress.length === 0 || progress.some((reported) => reported === null)) {
    return null;
  }
  const total = progress.reduce((sum, reported) => sum + reported!.percent, 0);
  return Math.round(total / progress.length);
}
