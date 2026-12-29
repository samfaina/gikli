// Which Project tabs the scrolling row hides, where it fades, when it scrolls back to the tab in view, and where the focus goes
// when the menu of every tab is drawn again, which the window draws and this decides, with no DOM, so the rules are tested on their own (ADR-0014).

/** A span on one axis, as the row or a tab takes it: where it starts and ends, in the same units. */
export interface Extent {
  start: number;
  end: number;
}

/** How far a tab may lie past the edge of the row and still count as wholly in it: the pixels that rounding takes off. */
const ROUNDING = 1;

/** The places of the tabs of `tabs` the row `row` hides: those it does not show whole, a tab cut off halfway among them. */
export function hiddenTabs(row: Extent, tabs: readonly Extent[]): number[] {
  return tabs.flatMap((tab, place) => (tab.start < row.start - ROUNDING || tab.end > row.end + ROUNDING ? [place] : []));
}

/** Which edges of the row cut tabs off, and so fade. */
export interface Fade {
  start: boolean;
  end: boolean;
}

/**
 * The edges of the row that cut a tab off: the start while a tab lies before it, the end while one lies past it. Drawn from the
 * tabs, as {@link hiddenTabs} is, and not from how far the row is scrolled, which counts its padding too: the row fades exactly
 * where the button counts a tab hidden.
 */
export function fadedEdges(row: Extent, tabs: readonly Extent[]): Fade {
  return {
    start: tabs.some((tab) => tab.start < row.start - ROUNDING),
    end: tabs.some((tab) => tab.end > row.end + ROUNDING),
  };
}

/** When the row scrolls back to the tab in view, so that it stays whole as widths change (#559). */
export interface TabKeeper {
  /**
   * The row was looked at, with these widths of the row and the tab in view: `whole` says whether it showed that tab whole. A look
   * at other widths than those last sized does not count: it is of a change not acted on yet, as when the button of the tabs
   * hidden has just taken its room and a scroll of the row is looked at before the row is sized again.
   */
  seen(whole: boolean, row: number, tab: number): void;
  /**
   * The row and the tab in view now have these widths: whether the row scrolls to the tab. It does when either changed and the row
   * showed the tab whole when last looked at, not when it was out, where the wheel may have turned it.
   */
  sized(row: number, tab: number): boolean;
}

export function createTabKeeper(): TabKeeper {
  let widths = "";
  let wasWhole = true;
  const measure = (row: number, tab: number): string => `${row} ${tab}`;
  return {
    seen: (whole, row, tab) => {
      if (measure(row, tab) === widths) {
        wasWhole = whole;
      }
    },
    sized: (row, tab) => {
      const now = measure(row, tab);
      if (now === widths) {
        return false;
      }
      widths = now;
      return wasWhole;
    },
  };
}

/**
 * The tab whose row of the menu takes the focus once the menu is drawn again for the tabs `shown`, in their order: the one that held
 * it while that tab is open, else the tab in view, else the first. Null when no tab is open.
 */
export function rowToFocus<Tab>(focused: Tab | null, shown: readonly Tab[], inView: Tab | null): Tab | null {
  if (focused !== null && shown.includes(focused)) {
    return focused;
  }
  if (inView !== null && shown.includes(inView)) {
    return inView;
  }
  return shown[0] ?? null;
}
