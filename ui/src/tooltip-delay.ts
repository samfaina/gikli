// How long a tooltip waits before it comes, given the order of what happened, with no DOM so the rule is tested on its own
// (ADR-0014).

/** How long the pointer rests on an element, or the focus, before its tooltip shows. */
const DELAY_MS = 500;
/** How long after a tooltip went, because the pointer left, the next one still comes at once. */
const GRACE_MS = 300;

/** Told what happens to the tooltips, says how long the next one waits. Times are in milliseconds, of any one clock. */
export class TooltipDelay {
  #showing = false;
  /** When the last one that showed went because the pointer left; null when that no longer brings the next one at once. */
  #leftAt: number | null = null;

  /** A tooltip is on screen. */
  showed(): void {
    this.#showing = true;
  }

  /** The element of the tooltip was left, at `now`: it says something only when its tooltip was on screen. */
  left(now: number): void {
    if (this.#showing) {
      this.#showing = false;
      this.#leftAt = now;
    }
  }

  /** Escape, a click or a scroll took the tooltip away, or something that would lie under it opened. */
  dismissed(): void {
    this.#showing = false;
    this.#leftAt = null;
  }

  /** How long the tooltip asked for at `now` waits. */
  before(now: number): number {
    return this.#showing || (this.#leftAt !== null && now - this.#leftAt <= GRACE_MS) ? 0 : DELAY_MS;
  }
}
