// Keeps the commits of a list where they are when an error over it takes its room or gives it back: it measures the card,
// and scrolls the list and sizes the tail under its rows as `place-under-error.ts` decides.

import { placeUnderError, type BeforeChange } from "./place-under-error";

export interface KeptInPlace {
  /** How far the list is scrolled for the error above it: as far as that, it is at its top. */
  room(): number;
  /** Makes `change` to what the message says, and keeps the rows in place at once, so that they are measured where they stay. */
  around(change: () => void): void;
}

/** Keeps the rows of `list` in place under what `message`, above it, says. */
export function keepInPlace(message: HTMLElement, list: HTMLElement): KeptInPlace {
  let room = 0;

  /** How high what the list holds is, its padding included and its tail not: `scrollHeight` is never less than the list. */
  function contentHeight(): number {
    const last = list.lastElementChild;
    if (last === null) {
      return 0;
    }
    const bottom = last.getBoundingClientRect().bottom - list.getBoundingClientRect().top + list.scrollTop;
    return bottom + parseFloat(getComputedStyle(list).paddingBottom);
  }

  /** A full empty state, or the words of a read, in the middle of a card with no commits. */
  const inTheMiddle = (): boolean => message.querySelector(":scope > :is(.empty-state-full, .read-words)") !== null;
  /** Whether there are commits on screen to keep in place. */
  const commitsStand = (): boolean => !inTheMiddle() && list.querySelector(".list-row") !== null;

  /** Scrolls the list, as `before` found it, by the height the error over it now takes, as {@link placeUnderError} says. */
  function settle(before: BeforeChange): void {
    // A list out of view has no height to go by.
    if (list.clientHeight === 0) {
      return;
    }
    // An error is a message in place, or the note of an action that failed.
    const error = message.querySelector(":scope > :is(.message, .log-note)") === null ? 0 : message.offsetHeight;
    const placed = placeUnderError(room, before, { error, middle: inTheMiddle(), view: list.clientHeight, content: contentHeight() });
    room = placed.room;
    if (placed.tail !== null) {
      list.style.setProperty("--list-tail", `${placed.tail}px`);
    }
    if (placed.scroll !== null) {
      list.scrollTop = placed.scroll;
    }
  }

  // The message also changes its height by itself, as when the window gets narrower.
  new ResizeObserver(() => settle({ scrolled: list.scrollTop, stood: commitsStand() })).observe(message);

  return {
    room: () => room,
    around(change) {
      // Read first: once the message has changed, the list may already be taller and scrolled back to its end.
      const before = { scrolled: list.scrollTop, stood: commitsStand() };
      change();
      settle(before);
    },
  };
}
