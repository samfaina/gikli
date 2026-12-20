// Where a floating list goes in the window: under the control that opens it, above it, or, for a select, over it; and where a
// menu opened at a point goes. No DOM, so the rules are tested on their own (ADR-0014).

/** Where to put a floating list: its corner in the window, and how tall it can be, past which it scrolls. */
export interface ListPlace {
  left: number;
  top: number;
  maxHeight: number;
}

/** Where `start` leaves a box of `size` px whole in a `room` px wide or high window, `gap` px from its edges. */
function inside(start: number, size: number, room: number, gap: number): number {
  return Math.max(gap, Math.min(start, room - gap - size));
}

/**
 * The place of a menu of the size `menu` opened at `point`, as a right click opens one, in a window of the size `window`: its
 * corner at the point, moved in as far as it needs to show whole, `gap` px from the edges. One taller than the window takes its
 * height and scrolls.
 */
export function placeAtPoint(
  point: { x: number; y: number },
  menu: { width: number; height: number },
  window: { width: number; height: number },
  gap: number,
): ListPlace {
  const maxHeight = window.height - 2 * gap;
  const height = Math.min(menu.height, maxHeight);
  return { left: inside(point.x, menu.width, window.width, gap), top: inside(point.y, height, window.height, gap), maxHeight };
}

/**
 * The place of a list of the size `list` for the control at `control`, in a window of the size `window`, `gap` px from the control
 * and from the edges of the window. It goes under the control, or above it when there is no room under; with room on neither side
 * it covers the control, so it shows whole, and one taller than the window takes its height and scrolls. With `keepsControl`, as
 * beside a text field, where the user reads what they type, it never covers it: it goes where there is more room, and scrolls. A
 * control scrolled out of the window counts there as at the edge it left by, so the list stays inside.
 */
export function placeList(
  control: { left: number; top: number; bottom: number },
  list: { width: number; height: number },
  window: { width: number; height: number },
  gap: number,
  keepsControl = false,
): ListPlace {
  const maxHeight = window.height - 2 * gap;
  const height = Math.min(list.height, maxHeight);
  const below = control.bottom + gap;
  const above = control.top - gap - height;
  const fits = (top: number): boolean => top >= gap && top + height <= window.height - gap;
  const left = inside(control.left, list.width, window.width, gap);
  if (keepsControl) {
    const inView = (y: number): number => Math.max(0, Math.min(y, window.height));
    const under = inView(control.bottom) + gap;
    const roomUnder = Math.max(0, window.height - gap - under);
    const roomOver = Math.max(0, inView(control.top) - 2 * gap);
    return list.height <= roomUnder || (list.height > roomOver && roomUnder >= roomOver)
      ? { left, top: under, maxHeight: roomUnder }
      : { left, top: inView(control.top) - gap - Math.min(list.height, roomOver), maxHeight: roomOver };
  }
  return {
    left,
    top: fits(below) ? below : fits(above) ? above : inside(below, height, window.height, gap),
    maxHeight,
  };
}
