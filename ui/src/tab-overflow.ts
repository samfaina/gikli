// Which Project tabs the scrolling row hides, where it fades, and where the focus goes when the menu of every tab is drawn again,
// which the window draws and this decides, with no DOM, so the rules are tested on their own (ADR-0014).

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
