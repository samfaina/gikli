// What a row of the Log draws of its bullets and subject for the width of its column, with no DOM, so the rule is tested on
// its own (ADR-0014). A row draws one bullet, the count of those left out and the subject, and on HEAD's commit also its
// first tag while there is room for it. `log-summary.ts` measures the parts and draws them as this says.

/** The widths a row has to share, in px. */
export interface RowWidths {
  /** The column of the bullets and the subject. */
  column: number;
  /** What is between a part and the next. */
  gap: number;
  /** The first bullet, as wide as its name asks, up to the widest a bullet gets. */
  bullet: number;
  /** Whether it is the bullet of HEAD, or of the branch HEAD is on, which stays whole. */
  head: boolean;
  /** The room the cloud of a remote branch takes in the bullet, 0 without one. */
  cloud: number;
  /** The tag beside HEAD's bullet, whole, or null when there is none to draw there. */
  tag: number | null;
  /** The count of the bullets left out without the tag, and beside it. 0 when none is left out. */
  count: number;
  countBesideTag: number;
  /** The subject, whole. */
  subject: number;
  /** The least a bullet is cut down to before the subject gives up the rest of its room, without the cloud's. */
  leastBullet: number;
  /** The least the subject keeps before a bullet gives up any room. */
  leastSubject: number;
  /** The padding and border of a bullet, which it cannot be narrower than. */
  bulletEdges: number;
}

/** What a row draws, and how wide. The count is always as wide as it asks. */
export interface RowFit {
  /** Whether the tag shows beside HEAD's bullet. */
  tag: boolean;
  /** The width of the first bullet, 0 for no bullet at all. */
  bullet: number;
  subject: number;
}

/**
 * What a row draws in its column. What gives way as it gets narrower, in this order: the tag beside HEAD's bullet goes to
 * the count; the subject shortens down to its least width; the bullet shortens down to its own, unless it is HEAD's; the
 * subject gives up the rest; and at last the bullet shrinks below its least width. The count is never cut.
 */
export function fitRow(widths: RowWidths): RowFit {
  const { column, gap, bullet, subject } = widths;
  const after = (part: number): number => (part > 0 ? gap + part : 0);
  const leastSubject = Math.min(subject, widths.leastSubject);
  if (widths.tag !== null) {
    const beside = bullet + after(widths.tag) + after(widths.countBesideTag);
    if (beside + after(leastSubject) <= column) {
      return { tag: true, bullet, subject: Math.max(0, Math.min(subject, column - beside - gap)) };
    }
  }
  const room = column - after(widths.count);
  const least = widths.head ? bullet : Math.min(bullet, widths.leastBullet + widths.cloud);
  const width = Math.min(bullet, Math.max(least, room - after(leastSubject)), room);
  const drawn = width < widths.bulletEdges ? 0 : width;
  return { tag: false, bullet: drawn, subject: Math.max(0, Math.min(subject, room - width - gap)) };
}

/** What a bullet writes of a name with folders that does not fit it whole. */
export interface CutName {
  /** The name with a mark in place of its folders, its end cut by the ellipsis of the bullet where it has to be. */
  marked: string;
  /** The least of `marked` that still says something: the mark stays only in a bullet where this fits. */
  least: string;
  /** The last part alone, for a bullet with no room for `least`. */
  leaf: string;
}

/**
 * What a bullet can write of `name` once it does not fit, as it gives up its folders before its end, or null when it has
 * no folders to give up.
 */
export function cutForms(name: string): CutName | null {
  const slash = name.lastIndexOf("/");
  if (slash < 0) {
    return null;
  }
  const leaf = name.slice(slash + 1);
  const letters = [...leaf];
  return { marked: `…/${leaf}`, least: letters.length > 2 ? `…/${letters.slice(0, 2).join("")}…` : `…/${leaf}`, leaf };
}
