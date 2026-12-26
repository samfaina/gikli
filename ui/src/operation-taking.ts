// The actions being taken on an Operation in progress from its banner, with no DOM, as it depends on the order of events (ADR-0014):
// while any is, every button of the banner waits; and the focus its button had as it started goes past the banner if the operation is
// over, which only the read of the operation after the action tells. The changes are read apart, and may be read before it.

export interface OperationTaking {
  /** An action starts, with the focus in the banner or not. */
  start(focusInBanner: boolean): void;
  /** An action ended, whichever way. */
  end(): void;
  /** Whether any action is being taken. */
  any(): boolean;
  /** The operation was read: whether the focus counts as in the banner, which it does until the first read after the action. */
  operationRead(): boolean;
}

export function createOperationTaking(): OperationTaking {
  let taking = 0;
  let focusWasInBanner = false;
  return {
    start(focusInBanner) {
      focusWasInBanner = focusInBanner;
      taking++;
    },
    end() {
      taking--;
    },
    any: () => taking > 0,
    operationRead() {
      const was = focusWasInBanner;
      if (taking === 0) {
        focusWasInBanner = false;
      }
      return was;
    },
  };
}
