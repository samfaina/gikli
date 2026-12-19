// Where the focus goes when what had it left the window (#467): the tab in view, or what stands in for it with none.

/**
 * What takes the focus: the tab in view; Open Folder… on the welcome screen; the + of the strip; or an item of the Navigation
 * bar.
 */
export type FocusTarget = "tabInView" | "openFolder" | "addProject" | "navigationBar";

/**
 * Where the focus goes while the window shows `tabs` tabs, one of them in view or none, after the start ended or not. With no tab,
 * the strip and its + are gone and the welcome screen takes their place, once the start has nothing left to open.
 */
export function focusTarget({ inView, tabs, started }: { inView: boolean; tabs: number; started: boolean }): FocusTarget {
  if (inView) {
    return "tabInView";
  }
  if (tabs > 0) {
    return "addProject";
  }
  return started ? "openFolder" : "navigationBar";
}

/** The focus an item holds while what it is meant for does not show yet, until something does that takes it. */
export class HeldFocus<Item> {
  private holder: Item | null = null;

  hold(holder: Item): void {
    this.holder = holder;
  }

  /**
   * Lets go of the focus, now that there is something to take it, and says whether it moves there: when `focused`, what has the
   * focus now, is still the item that held it, and not where the user took it meanwhile.
   */
  release(focused: Item | null): boolean {
    const held = this.holder !== null && focused === this.holder;
    this.holder = null;
    return held;
  }
}
