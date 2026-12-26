// What the capsule of an Operation in progress shows for the room it has, with no DOM, so the rule is tested on its own (ADR-0014).
// Its actions never give way; the rest does, one part after another, by what fits and not by the width of the window.
// `operation-capsule.ts` measures the parts and the room, and shows the capsule as this says.

/** The widths of the parts of a capsule, in px, each as wide as it asks. One the operation does not have is 0. */
export interface PartWidths {
  /** What is around the parts, at both ends. */
  edges: number;
  /** What is between a part and the next. */
  gap: number;
  /** The operation and its step. */
  bullet: number;
  route: number;
  /** Each name, whole, and all that goes with them, as the "onto" between them. */
  names: readonly number[];
  joint: number;
  /** How many files are in conflict. */
  files: number;
  actions: number;
  /** The whole capsule with its words in short, its actions beside them. */
  short: number;
}

/** The room there is for the capsule, in px: beside the title, 0 or less when there is none, and on a line of its own. */
export interface CapsuleRoom {
  beside: number;
  line: number;
}

/** What the capsule shows, and where. */
export interface CapsuleFit {
  /** In the row of the title, or on a line of its own under it. */
  place: "beside" | "line";
  /** The most each name is wide, or null when they do not show. */
  names: number | null;
  route: boolean;
  /** Whether the words show in short. */
  short: boolean;
  /** Whether the actions go on a row under the words. */
  actionsBelow: boolean;
}

/** The widest a name shows, and the narrowest it is cut down to before something else gives way. */
const NAME_MOST = 200;
const NAME_LEAST = 72;

type Shown = Pick<CapsuleFit, "names" | "route" | "short">;

/** The least of the words. */
const SHORT: Shown = { names: null, route: false, short: true };

/** The most each of `names` can be wide for all of them to fit in `room`, or null when they do not even at their narrowest. */
function widestName(names: readonly number[], room: number): number | null {
  const taken = (most: number): number => names.reduce((sum, name) => sum + Math.min(name, most), 0);
  for (let most = NAME_MOST; most >= NAME_LEAST; most--) {
    if (taken(most) <= room) {
      return most;
    }
  }
  return null;
}

/** What shows of the words, whole, in a row of `room` px, or null when they do not fit even without the route and the names. */
function fitWords(widths: PartWidths, room: number): Shown | null {
  const row = (...parts: number[]): number => {
    const shown = parts.filter((part) => part > 0);
    return shown.reduce((sum, part) => sum + part, 0) + widths.gap * (shown.length - 1);
  };
  if (widths.names.length > 0) {
    for (const route of widths.route > 0 ? [widths.route, 0] : [0]) {
      const names = widestName(widths.names, room - row(widths.bullet, route, widths.files) - widths.gap - widths.joint);
      if (names !== null) {
        return { names, route: route > 0, short: false };
      }
    }
  } else if (widths.route > 0 && row(widths.bullet, widths.route, widths.files) <= room) {
    return { names: null, route: true, short: false };
  }
  return row(widths.bullet, widths.files) <= room ? { names: null, route: false, short: false } : null;
}

/**
 * What the capsule shows in `room`. What gives way, in this order: the names shorten, the route goes, the names go, the words get
 * short; then it takes a line of its own and starts again with that room; and at last its actions go under the words, which start
 * again with the whole row.
 */
export function fitCapsule(widths: PartWidths, room: CapsuleRoom): CapsuleFit {
  for (const place of ["beside", "line"] as const) {
    const words = fitWords(widths, room[place] - widths.edges - widths.gap - widths.actions);
    if (words !== null || widths.short <= room[place]) {
      return { place, ...(words ?? SHORT), actionsBelow: false };
    }
  }
  return { place: "line", ...(fitWords(widths, room.line - widths.edges) ?? SHORT), actionsBelow: true };
}
