// Which side panes of the Log show, and whether each takes a column beside the graph or floats over it: from the room the
// view has, what the user keeps of each pane and what they did with a floating one. Only what the user does moves a pane.

import type { SidePane } from "./core";

export type LogPane = Exclude<SidePane, "stashes">;

/** Which commits a click or a key selects: one alone, or several. */
export type SelectionMode = "only" | "toggle" | "range";

/** Whether a pane shows, and whether it floats over the main card or has a column beside it, or would have it once shown. */
export interface PaneState {
  shown: boolean;
  floating: boolean;
}

export type LogPaneStates = Record<LogPane, PaneState>;

/** The panes as they are to be drawn, and whether they move there or are there at once. */
export interface Drawing {
  panes: LogPaneStates;
  animate: boolean;
}

export interface LogPanes {
  /** The panes as they are. */
  shown(): LogPaneStates;
  /** The cards of the view have `room` pixels of width. Null when no pane changes, as for every change below. */
  resized(room: number): Drawing | null;
  /** Which panes the user keeps, as the settings have it. */
  setKept(kept: Record<LogPane, boolean>): Drawing | null;
  /** The user pressed the button of `pane`. `keep` is what to save of it: nothing for a floating one. */
  toggle(pane: LogPane): { drawing: Drawing | null; keep: { pane: LogPane; shown: boolean } | null };
  /**
   * The user clicked a commit, or pressed Enter on it: commit details that float open. Not for a click that changes which
   * commits are selected (`mode`), which the pane over them would be in the way of.
   */
  commitChosen(mode?: SelectionMode): Drawing | null;
  /** The user pressed Escape: every floating pane closes. Null when none was open, and the key is not the panes'. */
  escaped(): Drawing | null;
  /** The log opens on a Repository, with no floating pane open. */
  opened(): Drawing | null;
}

/** The sizes of the stylesheet's tokens that decide where the panes go, in pixels. */
export interface PaneSizes {
  /** The least width a pane beside the graph leaves it. */
  graphMin: number;
  branches: number;
  commitDetails: number;
  /** The space between a pane and what is beside it. */
  gap: number;
}

export function createLogPanes(sizes: PaneSizes): LogPanes {
  /** What each pane takes from the graph beside it. */
  const taken: Record<LogPane, number> = { branches: sizes.branches + sizes.gap, commitDetails: sizes.commitDetails + sizes.gap };
  let room = 0;
  let kept: Record<LogPane, boolean> = { branches: true, commitDetails: true };
  /** The floating panes the user opened, which is not kept. */
  const open: Record<LogPane, boolean> = { branches: false, commitDetails: false };
  let last = states();

  function states(): LogPaneStates {
    // The commit details take their column first.
    const detailsBeside = room - taken.commitDetails >= sizes.graphMin;
    const detailsTake = detailsBeside && kept.commitDetails ? taken.commitDetails : 0;
    const branchesBeside = room - detailsTake - taken.branches >= sizes.graphMin;
    const state = (pane: LogPane, beside: boolean): PaneState =>
      beside ? { shown: kept[pane], floating: false } : { shown: open[pane], floating: true };
    return { branches: state("branches", branchesBeside), commitDetails: state("commitDetails", detailsBeside) };
  }

  /** Whether both panes can float open with neither over the other. */
  const bothFit = (): boolean => room >= sizes.branches + sizes.gap + sizes.commitDetails;

  /** Opens `pane` over the graph, closing the other one where they would overlap. */
  function openFloating(pane: LogPane): void {
    open[pane] = true;
    if (!bothFit()) {
      open[pane === "branches" ? "commitDetails" : "branches"] = false;
    }
  }

  function closeFloating(): void {
    open.branches = false;
    open.commitDetails = false;
  }

  /** What to draw after a change, which the panes move to when `animate`. */
  function changed(animate: boolean): Drawing | null {
    // As the window narrows with both open, the commit details stay, as they take their column first.
    if (open.branches && open.commitDetails && !bothFit()) {
      open.branches = false;
    }
    const panes = states();
    for (const pane of ["branches", "commitDetails"] as const) {
      // Beside the graph the setting holds, and what was done with the pane while it floated is forgotten.
      if (!panes[pane].floating) {
        open[pane] = false;
      }
    }
    if (samePane(panes.branches, last.branches) && samePane(panes.commitDetails, last.commitDetails)) {
      return null;
    }
    last = panes;
    return { panes, animate };
  }

  return {
    shown: () => last,
    resized(width) {
      room = width;
      return changed(false);
    },
    setKept(read) {
      kept = { branches: read.branches, commitDetails: read.commitDetails };
      return changed(false);
    },
    toggle(pane) {
      if (last[pane].floating) {
        if (open[pane]) {
          open[pane] = false;
        } else {
          openFloating(pane);
        }
        return { drawing: changed(true), keep: null };
      }
      kept[pane] = !kept[pane];
      return { drawing: changed(true), keep: { pane, shown: kept[pane] } };
    },
    commitChosen(mode = "only") {
      if (mode !== "only" || !last.commitDetails.floating) {
        return null;
      }
      openFloating("commitDetails");
      return changed(true);
    },
    escaped() {
      if (!open.branches && !open.commitDetails) {
        return null;
      }
      closeFloating();
      return changed(true);
    },
    opened() {
      closeFloating();
      return changed(false);
    },
  };
}

export function samePane(a: PaneState, b: PaneState): boolean {
  return a.shown === b.shown && a.floating === b.floating;
}

/** One state a pane is put in: with `motion` it moves there from the one before, and otherwise it is there at once. */
export interface PaneStep extends PaneState {
  motion: boolean;
}

/**
 * The states that take a pane from `drawn`, what is on screen, to `next`. A pane moves between out of sight and in sight of one
 * place: beside the graph or over it. So one that leaves goes from where it is, and one that comes from the other place is put
 * out of sight there first.
 */
export function paneSteps(drawn: PaneState | null, next: PaneState, animate: boolean): PaneStep[] {
  if (drawn === null || !animate || (!drawn.shown && !next.shown)) {
    return [{ ...next, motion: false }];
  }
  if (!next.shown) {
    return [{ shown: false, floating: drawn.floating, motion: true }];
  }
  if (drawn.floating === next.floating) {
    return [{ ...next, motion: true }];
  }
  return [
    { shown: false, floating: next.floating, motion: false },
    { ...next, motion: true },
  ];
}
