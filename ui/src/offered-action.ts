// What a dialog offers to do, and whether it does it now. A second offer can reach the dialog while the action of the first
// one runs, as when a push after a commit is rejected meanwhile; this decides which the dialog shows, with no DOM, so the
// rules are tested on their own (ADR-0014).

/** What a dialog offers, of the type `Offer`, and whether its action runs. */
export interface OfferedAction<Offer> {
  /** Makes `offer` what the dialog offers, and says whether it did: not while the action of the one it offers runs. */
  offer(offer: Offer): boolean;
  /** What to run now, which runs from here to {@link end}: null when nothing is offered, or while it runs already. */
  start(): Offer | null;
  /** The action ended. */
  end(): void;
  /** Whether the action runs. */
  running(): boolean;
  /** Offers nothing any more, as once the dialog closed. */
  withdraw(): void;
}

export function offeredAction<Offer>(): OfferedAction<Offer> {
  let offered: Offer | null = null;
  let running = false;
  return {
    offer(offer) {
      if (running) {
        return false;
      }
      offered = offer;
      return true;
    },
    start() {
      if (running || offered === null) {
        return null;
      }
      running = true;
      return offered;
    },
    end() {
      running = false;
    },
    running: () => running,
    withdraw() {
      offered = null;
    },
  };
}
