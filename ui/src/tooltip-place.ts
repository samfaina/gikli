// Where a tooltip goes in the window, cards included, with no DOM so the rules are tested on their own (ADR-0014).

/** A part of the window, in its coordinates. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The corner of a tooltip in the window. */
export interface Place {
  left: number;
  top: number;
}

/**
 * What a tooltip keeps clear of besides its element: the menu, list or capsule the element is in, which it goes beside at the
 * side asked for, or the group of options it goes under.
 */
export type Around = { side: "left" | "right"; container: Box } | { under: Box };

/** The widest an element is that a tooltip is centred on rather than started at its left edge, as an icon. */
const ICON_WIDTH = 48;
/** How far before the centre of an icon a tooltip starts at most, so that a short one is centred on it. */
const BEFORE_CENTRE = 60;

/** Where `start` leaves a box of `size` px whole in a `room` px wide or high window, `gap` px from its edges. */
function inside(start: number, size: number, room: number, gap: number): number {
  return Math.max(gap, Math.min(start, room - gap - size));
}

/**
 * The place of a tooltip of the size `tooltip` for the element at `anchor`, in a window of the size `window`, `gap` px from the
 * element and from the edges of the window.
 */
export function placeTooltip(anchor: Box, tooltip: Size, window: Size, gap: number, around?: Around): Place {
  const x = (start: number): number => inside(start, tooltip.width, window.width, gap);
  const y = (start: number): number => inside(start, tooltip.height, window.height, gap);
  const fitsUnder = (box: Box): boolean => box.bottom + gap >= gap && box.bottom + gap + tooltip.height <= window.height - gap;

  if (around !== undefined && "side" in around) {
    const { container } = around;
    const right = container.right + gap;
    const left = container.left - gap - tooltip.width;
    const sides = [
      { left: right, fits: right + tooltip.width <= window.width - gap },
      { left, fits: left >= gap },
    ];
    const beside = (around.side === "right" ? sides : sides.reverse()).find((side) => side.fits);
    if (beside !== undefined) {
      return { left: beside.left, top: y((anchor.top + anchor.bottom) / 2 - tooltip.height / 2) };
    }
    if (fitsUnder(container)) {
      return { left: x(anchor.left), top: container.bottom + gap };
    }
  } else if (around !== undefined) {
    const over = around.under.top - gap - tooltip.height;
    if (fitsUnder(around.under)) {
      return { left: x(anchor.left), top: around.under.bottom + gap };
    }
    if (over >= gap) {
      return { left: x(anchor.left), top: over };
    }
  }

  const width = anchor.right - anchor.left;
  const start = width <= ICON_WIDTH ? anchor.left + width / 2 - Math.min(tooltip.width / 2, BEFORE_CENTRE) : anchor.left;
  const under = fitsUnder(anchor) || window.height - anchor.bottom >= anchor.top;
  return { left: x(start), top: y(under ? anchor.bottom + gap : anchor.top - gap - tooltip.height) };
}
