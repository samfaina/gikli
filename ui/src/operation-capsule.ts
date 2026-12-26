// The place of the capsule of an Operation in progress in the header of the view in view: between the title and the view's actions, or
// on a line of its own under them where it does not fit. It never moves the title or the actions, so the cards move only for that
// line. It measures the parts of the capsule and the room, shows what `operation-capsule-fit.ts` decides, and does it again when the
// header or what it holds changes.

import type { OperationBanner } from "./operation-banner";
import { fitCapsule } from "./operation-capsule-fit";

export interface CapsulePlace {
  /** Goes into `header`, the header of the view in view. */
  enter(header: HTMLElement): void;
  /** Shows `banner` in it, or nothing. */
  show(banner: OperationBanner | null): void;
  /** Stops following the header, as when the tab closes. */
  stop(): void;
}

/** Gives the capsule its place with `place`, the element that holds it, which goes from a header to another. */
export function createCapsulePlace(place: HTMLElement): CapsulePlace {
  let header: HTMLElement | null = null;
  let banner: OperationBanner | null = null;

  const resized = new ResizeObserver(() => fit());
  const changed = new MutationObserver((records) => {
    if (records.some(({ target }) => !place.contains(target))) {
      watchParts();
      fit();
    }
  });
  // Words measured before the font is there are of another width.
  void document.fonts.ready.then(() => fit());

  /** Follows the size of the header, and of all it holds but the capsule. */
  function watchParts(): void {
    resized.disconnect();
    if (header !== null) {
      [header, ...header.children].filter((part) => part !== place).forEach((part) => resized.observe(part));
    }
  }

  /** The room beside the title, with the capsule out of the row: what the title leaves of its line, or none when it wraps. */
  function roomBeside(shown: HTMLElement): number {
    const title = shown.querySelector<HTMLElement>(":scope > .view-title");
    if (title === null) {
      return 0;
    }
    const text = document.createRange();
    text.selectNodeContents(title);
    const lines = [...text.getClientRects()].filter((rect) => rect.width > 0);
    if (lines.length === 0 || Math.max(...lines.map(({ top }) => top)) >= Math.min(...lines.map(({ bottom }) => bottom))) {
      return 0;
    }
    const free = title.getBoundingClientRect().right - Math.max(...lines.map(({ right }) => right));
    // One more in the row takes one more gap. The px less is what the title can round up to.
    const gaps = parseFloat(getComputedStyle(shown).columnGap) + parseFloat(getComputedStyle(place).marginLeft);
    return Math.floor(free - gaps) - 1;
  }

  /** Puts the place in the row, after the title, or after all the header holds, where its own line is, so that Tab goes as it reads. */
  function order(shown: HTMLElement, at: "beside" | "line"): void {
    const title = at === "beside" ? shown.querySelector(":scope > .view-title") : null;
    const before = title ?? [...shown.children].filter((part) => part !== place).at(-1) ?? null;
    if (place.parentElement === shown && place.previousElementSibling === before) {
      return;
    }
    // Moving it takes the focus of what it holds away.
    const held = place.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    if (before === null) {
      shown.append(place);
    } else {
      before.after(place);
    }
    held?.focus({ preventScroll: true });
  }

  function fit(): void {
    if (header === null || banner === null || header.getClientRects().length === 0) {
      return;
    }
    place.dataset.place = "measured";
    const widths = banner.measure();
    const beside = roomBeside(header);
    place.dataset.place = "line";
    const line = Math.floor(place.getBoundingClientRect().width);
    const found = fitCapsule(widths, { beside, line });
    place.dataset.place = found.place;
    order(header, found.place);
    banner.show(found);
    // What this changed is no news.
    changed.takeRecords();
  }

  return {
    enter(next) {
      if (header === next) {
        return;
      }
      header = next;
      order(next, "beside");
      changed.disconnect();
      changed.observe(next, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
      watchParts();
      fit();
    },
    show(next) {
      banner = next;
      place.replaceChildren(...(next === null ? [] : [next.view]));
      place.hidden = next === null;
      // The title goes back to what it is in a header with no capsule.
      delete place.dataset.place;
      fit();
    },
    stop() {
      resized.disconnect();
      changed.disconnect();
      header = null;
    },
  };
}
