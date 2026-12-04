// The Navigation bar: the column of icons at the left of the window that switches between the views. Changes, Log and
// Stashes are the views of the Project in view, and show only while there is one; Operation Log and Settings, at its foot,
// are the app's. It only switches views: what each view shows is up to the view.
//
// It is one stop of the Tab key, on the view in view, and the arrow keys move between its items, as in a toolbar.

import { element } from "./dom";
import { icon, type IconName } from "./icons";
import { t, type StringKey } from "./strings";

/** The views of the Project in view. */
export type ProjectView = "changes" | "log" | "stashes";

/** Every view the Navigation bar switches to. */
export type View = ProjectView | "operation-log" | "settings";

export interface NavigationBar {
  /** Marks `view` as the one in view, or none, as while the window shows no Project. */
  mark(view: View | null): void;
  /** Shows the views of a Project, or hides them while the window shows none. */
  showProjectViews(shown: boolean): void;
}

const ITEMS: Record<View, { label: StringKey; icon: IconName }> = {
  changes: { label: "changesTitle", icon: "file-diff" },
  log: { label: "logOpen", icon: "git-graph" },
  stashes: { label: "stashesOpen", icon: "layers" },
  "operation-log": { label: "operationLog", icon: "scroll-text" },
  settings: { label: "settings", icon: "settings" },
};

/** The Navigation bar of index.html. `chosen` switches to the view the user chose. */
export function createNavigationBar(chosen: (view: View) => void): NavigationBar {
  const bar = element<HTMLElement>("navigation-bar");
  const projectGroup = element<HTMLElement>("navigation-project");
  const items = [...bar.querySelectorAll<HTMLButtonElement>(".navigation-item")];
  bar.setAttribute("aria-label", t("navigationTitle"));

  for (const item of items) {
    const { label, icon: name } = ITEMS[item.dataset.view as View];
    item.setAttribute("aria-label", t(label));
    item.title = t(label);
    item.dataset.tooltipSide = "right";
    item.replaceChildren(icon(name));
    item.addEventListener("click", () => {
      // A clicked item keeps the focus, so it takes the stop of the Tab key with it.
      focusItem(item);
      chosen(item.dataset.view as View);
    });
  }

  bar.addEventListener("keydown", (event) => {
    const shown = shownItems();
    const from = shown.indexOf(document.activeElement as HTMLButtonElement);
    if (from === -1) {
      return;
    }
    const to =
      event.key === "ArrowDown"
        ? (from + 1) % shown.length
        : event.key === "ArrowUp"
          ? (from + shown.length - 1) % shown.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? shown.length - 1
              : null;
    if (to !== null) {
      event.preventDefault();
      focusItem(shown[to]!);
    }
  });

  /** The items on screen: the views of a Project only while there is one. */
  function shownItems(): HTMLButtonElement[] {
    return items.filter((item) => item.closest("[hidden]") === null);
  }

  /** The item the Tab key stops on: the one marked, or the first shown. */
  function setTabStop(): void {
    const shown = shownItems();
    const stop = shown.find((item) => item.getAttribute("aria-current") === "page") ?? shown[0];
    for (const item of items) {
      item.tabIndex = item === stop ? 0 : -1;
    }
  }

  /** Moves the focus, and the stop of the Tab key, to `item`. */
  function focusItem(item: HTMLButtonElement): void {
    for (const other of items) {
      other.tabIndex = other === item ? 0 : -1;
    }
    item.focus();
  }

  function mark(view: View | null): void {
    for (const item of items) {
      if (item.dataset.view === view) {
        item.setAttribute("aria-current", "page");
      } else {
        item.removeAttribute("aria-current");
      }
    }
    // The focus stays where the user left it; only the stop of the Tab key follows the view.
    if (!bar.contains(document.activeElement)) {
      setTabStop();
    }
  }

  function showProjectViews(shown: boolean): void {
    projectGroup.hidden = !shown;
    setTabStop();
  }

  setTabStop();
  return { mark, showProjectViews };
}
