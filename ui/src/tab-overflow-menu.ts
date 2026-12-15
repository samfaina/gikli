// The button that shows when the row of Project tabs hides some, with the menu of every open Project it opens, and the fade at the
// edges of the row where it cuts tabs off. The window tells it when its tabs change; it works out what the row hides (`tab-overflow.ts`)
// and draws the button, the menu and the fade again.

import { icon } from "./icons";
import { t } from "./strings";
import { fadedEdges, hiddenTabs, rowToFocus } from "./tab-overflow";

/** What the menu needs to know about an open tab. */
export interface OverflowTab<Tab> {
  /** What the window calls the tab by. */
  key: Tab;
  /** Its tab in the row. */
  strip: HTMLElement;
  /** The name its tab shows. */
  name: string;
  /** Its tooltip: its folder, with what its marker says. */
  title: string;
  /** What its marker shows (`data-marker`), or null while it marks nothing. */
  marker: string | null;
  /** Whether its marker is the dot of a tab that needs attention. */
  attention: boolean;
  /** Whether it is the tab in view. */
  inView: boolean;
}

export interface TabOverflowHost<Tab> {
  /** The open tabs, in the order of the row. */
  tabs(): OverflowTab<Tab>[];
  /** The user chose `tab` in the menu: it comes into view, the row scrolls to it and it takes the focus. */
  choose(tab: Tab): void;
  /** Gives the focus to the tab in view. */
  focusTabInView(): void;
}

export interface TabOverflow {
  /** The tabs, their names or their markers changed, or the tab in view did: the button and the menu follow. */
  changed(): void;
  /** Closes the menu, if it is open. */
  close(): void;
}

/**
 * Writes the marker `marker` (a `data-marker` of a Project tab, or null for none) in `span`: its dot or ring by its data attribute,
 * and the spinner of a running operation as an icon. The tab and the menu of every tab both show their marker through here.
 */
export function showMarker(span: HTMLElement, marker: string | null): void {
  // Written again as it is, the spinner would be a new one and start its turn over each time the menu is drawn.
  if (marker !== null && span.dataset.marker === marker) {
    return;
  }
  span.hidden = marker === null;
  if (marker === null) {
    delete span.dataset.marker;
    span.replaceChildren();
    return;
  }
  span.dataset.marker = marker;
  span.replaceChildren(...(marker === "running" ? [icon("loader-circle")] : []));
}

/**
 * Makes the button and its menu work for the row `row` of tabs: the button shows between the row and the +, only while the row hides
 * some tab, with how many, and opens the menu of every tab.
 */
export function createTabOverflow<Tab>(
  elements: { row: HTMLElement; button: HTMLButtonElement; menu: HTMLElement },
  host: TabOverflowHost<Tab>,
): TabOverflow {
  const { row, button, menu } = elements;

  const count = document.createElement("span");
  count.className = "tab-overflow-count";
  count.dataset.testid = "tab-overflow-count";
  const dot = document.createElement("span");
  dot.className = "tab-overflow-dot";
  dot.dataset.testid = "tab-overflow-dot";
  dot.hidden = true;
  button.replaceChildren(count, dot, icon("chevron-down"));
  button.hidden = true;
  menu.setAttribute("aria-label", t("tabOverflowMenu"));

  /** The row of the menu of each tab, which stays while its tab is open so the focus is not lost when the menu is drawn again. */
  const rows = new Map<Tab, HTMLButtonElement>();

  /** What the button last said, so that it is written again only when it changes. */
  let said = "";

  /** The tooltip each row last got: set again under the pointer, a title would bring the system's own tooltip back over ours. */
  const titles = new Map<Tab, string>();

  function isOpen(): boolean {
    return !menu.hidden;
  }

  button.addEventListener("click", () => (isOpen() ? close() : open()));
  // So that clicking in the menu does not take the focus from it, which would close it first.
  menu.addEventListener("mousedown", (event) => event.preventDefault());
  menu.addEventListener("focusout", (event) => {
    if (!(event.relatedTarget instanceof Node && (menu.contains(event.relatedTarget) || event.relatedTarget === button))) {
      close();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const from = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      // The menu closes, and nothing under it.
      event.stopPropagation();
      close();
      button.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const to = from === -1 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (from + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items[to]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    }
  });

  /** Opens the menu under the button, with the focus on the row of the tab in view. */
  function open(): void {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    draw();
    const under = button.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(menu).getPropertyValue("--space-2"));
    menu.style.left = `${Math.max(0, Math.min(under.left, window.innerWidth - menu.offsetWidth))}px`;
    menu.style.top = `${under.bottom + gap}px`;
    const inView = host.tabs().find((tab) => tab.inView)?.key;
    (inView === undefined ? undefined : rows.get(inView))?.focus();
  }

  function close(): void {
    if (isOpen()) {
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
    }
  }

  /** The row of the menu for `tab`, made once. */
  function rowOf(tab: OverflowTab<Tab>): HTMLButtonElement {
    let made = rows.get(tab.key);
    if (made === undefined) {
      made = document.createElement("button");
      made.type = "button";
      made.className = "tab-overflow-item";
      made.dataset.testid = "tab-overflow-item";
      made.dataset.tooltipSide = "left";
      made.setAttribute("role", "menuitemradio");
      const name = document.createElement("span");
      name.className = "tab-overflow-item-name";
      const marker = document.createElement("span");
      marker.className = "project-tab-marker";
      marker.dataset.testid = "tab-overflow-item-marker";
      made.append(icon("check"), name, marker);
      made.addEventListener("click", () => {
        close();
        host.choose(tab.key);
      });
      rows.set(tab.key, made);
    }
    return made;
  }

  /**
   * Draws the menu again for the tabs open now: one row for each, in the order of the tabs, the tab in view checked. The rows that
   * stay are kept and written in place, so a row that holds the focus keeps it; when its tab closed, the focus goes to the row of the
   * tab in view before its row goes.
   */
  function draw(): void {
    const tabs = host.tabs();
    const keys = tabs.map((tab) => tab.key);
    const held = [...rows].find(([, made]) => made === document.activeElement)?.[0] ?? null;
    const inView = tabs.find((tab) => tab.inView)?.key ?? null;
    const target = rowToFocus(held, keys, inView);

    // Each row not in the menu yet goes before the next one that is, so the rows already there are never moved.
    tabs.forEach((tab, place) => {
      const made = rowOf(tab);
      made.dataset.folder = tab.strip.dataset.folder ?? "";
      if (titles.get(tab.key) !== tab.title) {
        titles.set(tab.key, tab.title);
        made.title = tab.title;
      }
      made.setAttribute("aria-label", tab.name);
      made.setAttribute("aria-checked", String(tab.inView));
      made.querySelector<HTMLElement>(".tab-overflow-item-name")!.textContent = tab.name;
      showMarker(made.querySelector<HTMLElement>(".project-tab-marker")!, tab.marker);
      if (made.parentElement !== menu) {
        const next = tabs.slice(place + 1).map((later) => rows.get(later.key)).find((later) => later?.parentElement === menu);
        menu.insertBefore(made, next ?? null);
      }
    });
    if (menu.contains(document.activeElement) && target !== null && target !== held) {
      rows.get(target)?.focus();
    }
    // The rows of the tabs that closed go now that the focus is not on one of them.
    for (const [key, made] of [...rows]) {
      if (!keys.includes(key)) {
        made.remove();
        rows.delete(key);
        titles.delete(key);
      }
    }
  }

  /** What the row hides now, and the button, the menu and the fade after it. */
  function update(): void {
    // While the strip gives way to Settings or the Operation Log it has no size: it is as it was when it comes back.
    if (row.getClientRects().length === 0) {
      return;
    }
    const tabs = host.tabs();
    const start = row.getBoundingClientRect().left + row.clientLeft;
    const shown = { start, end: start + row.clientWidth };
    const extents = tabs.map((tab) => {
      const { left, right } = tab.strip.getBoundingClientRect();
      return { start: left, end: right };
    });
    const hidden = hiddenTabs(shown, extents);
    const fade = fadedEdges(shown, extents);
    const edges = [fade.start ? "start" : "", fade.end ? "end" : ""].filter(Boolean).join(" ");
    if (edges === "") {
      row.removeAttribute("data-fade");
    } else if (row.dataset.fade !== edges) {
      row.dataset.fade = edges;
    }

    if (hidden.length === 0) {
      const heldFocus = isOpen() || document.activeElement === button;
      close();
      button.hidden = true;
      said = "";
      if (heldFocus) {
        host.focusTabInView();
      }
      return;
    }
    const attention = hidden.some((place) => tabs[place]!.attention);
    const words = [
      hidden.length === 1 ? t("tabOverflowOne") : t("tabOverflowMany", { count: String(hidden.length) }),
      ...(attention ? [t("tabOverflowAttention")] : []),
    ];
    const now = JSON.stringify([hidden.length, attention]);
    button.hidden = false;
    if (now !== said) {
      said = now;
      count.textContent = String(hidden.length);
      dot.hidden = !attention;
      button.title = words.join("\n");
      button.setAttribute("aria-label", words.join(" "));
    }
    if (isOpen()) {
      draw();
    }
  }

  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");

  /** The strips the row's size is watched through, as the tabs change. */
  const watched = new Set<HTMLElement>();
  // Not as the size changes: what update does can change the size of the row, which the observer would take for a loop.
  const resized = new ResizeObserver(() => requestAnimationFrame(update));
  resized.observe(row);
  row.addEventListener("scroll", () => update());

  /** Whether an update is already waiting for the end of what the window is doing. */
  let waiting = false;

  return {
    changed: () => {
      if (waiting) {
        return;
      }
      waiting = true;
      // Once the window has done all it does to the tabs in one go, as when one closes and another comes into view.
      queueMicrotask(() => {
        waiting = false;
        const strips = new Set(host.tabs().map((tab) => tab.strip));
        for (const strip of strips) {
          if (!watched.has(strip)) {
            watched.add(strip);
            resized.observe(strip);
          }
        }
        for (const strip of watched) {
          if (!strips.has(strip)) {
            watched.delete(strip);
            resized.unobserve(strip);
          }
        }
        update();
      });
    },
    close,
  };
}
