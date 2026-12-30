// A side pane of a view and the button in the view's header that puts it away and brings it back. The pane moves, or is there
// at once, as `log-panes.ts` says; styles.css draws the motion. A pane put away, or on its way out, takes no focus.

import { toggleAction } from "./header-actions";
import type { IconName } from "./icons";
import { paneSteps, samePane, type PaneState } from "./log-panes";

export interface SidePaneView {
  /** Draws the pane as `next`, moving it there when `animate`. */
  draw(next: PaneState, animate: boolean): void;
  /** Where the focus goes in place of the pane while it takes none, or null while it takes it. */
  standIn(): HTMLElement | null;
}

/** The button of the side pane that holds `element` while it takes no focus, for a focus that was to go back to it; else null. */
export function paneButtonFor(element: Element | null): HTMLElement | null {
  const pane = element?.closest(".side-pane[inert]") ?? null;
  return pane === null ? null : document.querySelector<HTMLElement>(`[aria-controls="${pane.id}"]`);
}

export function createSidePane(pane: HTMLElement, button: HTMLButtonElement, symbol: IconName, name: string): SidePaneView {
  const pressed = toggleAction(button, symbol, name);
  button.setAttribute("aria-controls", pane.id);
  /** What the pane is drawn as, or null before the first time. */
  let drawn: PaneState | null = null;

  function draw(next: PaneState, animate: boolean): void {
    pressed(next.shown);
    // One drawn so already is left as it is, on its way there too.
    if (drawn !== null && samePane(drawn, next)) {
      return;
    }
    if (!next.shown && pane.contains(document.activeElement)) {
      button.focus({ preventScroll: true });
    }
    for (const step of paneSteps(drawn, next, animate)) {
      pane.toggleAttribute("data-motion", step.motion);
      pane.toggleAttribute("data-floating", step.floating);
      pane.toggleAttribute("data-away", !step.shown);
      pane.inert = !step.shown;
      drawn = { shown: step.shown, floating: step.floating };
      if (!step.motion) {
        // Laid out as it is now, so that a motion that follows starts from here.
        void pane.offsetWidth;
      }
    }
  }

  return { draw, standIn: () => (pane.inert ? button : null) };
}
