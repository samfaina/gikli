// Where a floating list goes in the window: under the control that opens it, above it, or, for a select, over it. No DOM, so the
// rule is tested on its own (ADR-0014).

/** Where to put a floating list: its corner in the window, and how tall it can be, past which it scrolls. */
export interface ListPlace {
  left: number;
  top: number;
  maxHeight: number;
}

/**
 * The place of a list of the size `list` for the control at `control`, in a window of the size `window`, `gap` px from the control
 * and from the edges of the window. It goes under the control, or above it when there is no room under; with room on neither side
 * it covers the control, so it shows whole, and one taller than the window takes its height and scrolls. With `keepsControl`, as
 * beside a text field, where the user reads what they type, it never covers it: it goes where there is more room, and scrolls.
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
  const inside = (start: number, size: number, room: number): number => Math.max(gap, Math.min(start, room - gap - size));
  const left = inside(control.left, list.width, window.width);
  if (keepsControl) {
    const roomUnder = Math.max(0, window.height - gap - below);
    const roomOver = Math.max(0, control.top - 2 * gap);
    return list.height <= roomUnder || (list.height > roomOver && roomUnder >= roomOver)
      ? { left, top: below, maxHeight: roomUnder }
      : { left, top: control.top - gap - Math.min(list.height, roomOver), maxHeight: roomOver };
  }
  return {
    left,
    top: fits(below) ? below : fits(above) ? above : inside(below, height, window.height),
    maxHeight,
  };
}
