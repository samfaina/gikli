// What floats over the window beside what opened it, drawn by gikli: the list of choices of a control, and its menus. For each,
// where it opens, when it closes, and how the keys move in it. The control of a list keeps the focus and names the option in focus
// with aria-activedescendant, so a text field can open one as a select does, or to suggest values; in a modal dialog the list goes
// inside the dialog, to show over it, and no card cuts it off. A menu takes the focus itself, on one of its buttons. What decides
// which option or item a key goes to is in `list-step.ts`, and where a list or a menu goes in `list-place.ts`.

import { icon } from "./icons";
import { placeAtPoint, placeList } from "./list-place";
import { isTyping, stepItem, stepOption, stepRowItem, typedOption, typeText, type ListedOption, type Typed } from "./list-step";
import { dismissTooltip, followTooltip } from "./tooltip";

/** An option of a floating list. */
export interface ListRow extends ListedOption {
  /** Tells it from the others, also once the options change. */
  value: string;
  /** Its name is a path: too long for the list, it loses its start, as the folder it ends in tells it from the others. */
  path?: boolean;
}

export interface FloatingList {
  isOpen(): boolean;
  /**
   * Opens the list of `rows` beside the control, with the row `chosen` (-1 for none) marked and in focus, brought by the
   * `keyboard` or by the pointer.
   */
  open(rows: readonly ListRow[], chosen: number, keyboard: boolean): void;
  /** Draws `rows` in place of those shown, the option in focus staying where it is when it is still there. */
  setRows(rows: readonly ListRow[], chosen: number): void;
  /** Moves the focus in the list as `key` does: an arrow key, Home, End, PageUp or PageDown. */
  move(key: string): void;
  /** Takes the focus of the list off its options, and shows it from its top. */
  unfocus(): void;
  /** Goes to the option whose name starts with what the user has typed, `char` last. */
  type(char: string): void;
  /** Whether the user is still typing a name. */
  isTyping(): boolean;
  /** The row in focus, -1 for none. */
  active(): number;
  close(): void;
}

/** Counts the lists, so that each has an id of its own. */
let made = 0;

/** How the list of a text field that suggests values differs from that of a select. */
export interface Suggesting {
  /** What beside the control opens and closes the list: a press on it is left to it. */
  opener: HTMLElement;
}

/**
 * The list of choices of `control`, which calls `picked` with the row the user clicks. With `suggesting`, its rows are suggestions:
 * none is chosen, and none is in focus until the user takes the focus to one.
 */
export function createFloatingList(control: HTMLElement, picked: (index: number) => void, suggesting?: Suggesting): FloatingList {
  made += 1;
  const list = document.createElement("div");
  list.id = `floating-list-${made}`;
  list.className = "floating-list";
  list.dataset.testid = "select-list";
  list.setAttribute("role", "listbox");

  let rows: readonly ListRow[] = [];
  let chosen = -1;
  let active = -1;
  let typed: Typed | null = null;
  /** Ends what opening the list listens to; null while it is closed. */
  let open: AbortController | null = null;

  const option = (index: number): HTMLElement | null => (list.children[index] as HTMLElement | undefined) ?? null;

  /** Puts the focus of the list on the row `index`, and scrolls the list to show it. */
  function activate(index: number): void {
    option(active)?.removeAttribute("data-active");
    active = index;
    const found = option(active);
    if (found === null) {
      control.removeAttribute("aria-activedescendant");
      return;
    }
    found.setAttribute("data-active", "");
    control.setAttribute("aria-activedescendant", found.id);
  }

  /** Scrolls the list, and nothing around it, to show the option in focus. */
  function reveal(): void {
    const found = option(active);
    if (found === null) {
      return;
    }
    const above = found.offsetTop - list.clientTop;
    const below = above + found.offsetHeight - list.clientHeight;
    const gap = parseFloat(getComputedStyle(list).paddingTop);
    list.scrollTop = Math.min(above - gap, Math.max(list.scrollTop, below + gap));
  }

  /** Takes the focus of the list to the row `to`, which a key brought, and shows it. */
  function goTo(to: number | null): void {
    list.setAttribute("data-keyboard", "");
    if (to !== null) {
      activate(to);
      reveal();
    }
  }

  function draw(): void {
    list.replaceChildren(
      ...rows.map((row, index) => {
        const item = document.createElement("div");
        item.id = `${list.id}-${index}`;
        item.className = "floating-list-option";
        item.dataset.testid = "select-option";
        item.dataset.value = row.value;
        item.setAttribute("role", "option");
        // A suggestion says nothing here: a screen reader takes the one in focus as selected.
        if (suggesting === undefined) {
          item.setAttribute("aria-selected", String(index === chosen));
        }
        if (row.disabled === true) {
          item.setAttribute("aria-disabled", "true");
        }
        const label = document.createElement("span");
        if (row.path === true) {
          label.className = "floating-list-path";
          // Read left to right inside a label that runs right to left, so that what does not fit is cut at its start.
          const whole = document.createElement("bdi");
          whole.dir = "ltr";
          whole.textContent = row.label;
          label.append(whole);
        } else {
          label.textContent = row.label;
        }
        item.append(icon("check"), label);
        return item;
      }),
    );
  }

  /** Puts the list where it shows whole, or scrolls, beside the control as it is now. */
  function place(): void {
    const gap = parseFloat(getComputedStyle(list).getPropertyValue("--space-2"));
    const at = control.getBoundingClientRect();
    list.style.minWidth = `${Math.min(at.width, window.innerWidth - 2 * gap)}px`;
    // Measured where it has the whole window's width, so its size does not depend on where the last one was.
    list.style.left = "0";
    list.style.top = "0";
    const size = { width: list.offsetWidth, height: list.scrollHeight };
    const room = { width: window.innerWidth, height: window.innerHeight };
    const { left, top, maxHeight } = placeList(at, size, room, gap, suggesting !== undefined);
    list.style.left = `${left}px`;
    list.style.top = `${top}px`;
    list.style.maxHeight = `${maxHeight}px`;
  }

  /**
   * Says whole, in a tooltip, each name the list cuts off. Once for the options drawn, not each time the list is placed: the
   * tooltip that shows has taken the title of its option aside, and writing it again would bring the system's own over it.
   */
  function titleCutNames(): void {
    for (const label of list.querySelectorAll<HTMLElement>(".floating-list-option > span")) {
      if (label.scrollWidth > label.clientWidth) {
        const option = label.parentElement!;
        // Its tooltip keeps a path whole, and takes any other name for what it says.
        if (label.classList.contains("floating-list-path")) {
          option.dataset.tooltipPath = label.textContent!;
        }
        option.title = label.textContent!;
      }
    }
  }

  function close(): void {
    if (open === null) {
      return;
    }
    open.abort();
    open = null;
    typed = null;
    dismissTooltip();
    list.remove();
    control.setAttribute("aria-expanded", "false");
    control.removeAttribute("aria-controls");
    control.removeAttribute("aria-activedescendant");
  }

  /** Closes the list when what happens around it asks for it, until it closes by itself. */
  function watch(signal: AbortSignal): void {
    control.addEventListener("focusout", close, { signal });
    document.addEventListener(
      "pointerdown",
      (event) => {
        const pressed = event.target;
        if (!(pressed instanceof Node && [list, control, suggesting?.opener].some((element) => element?.contains(pressed)))) {
          close();
        }
      },
      { capture: true, signal },
    );
    // The control moved: what is around it scrolled, or the window changed its size. Scrolled out of the window, it keeps no list.
    const follow = (event: Event): void => {
      if (event.target === list) {
        return;
      }
      const at = control.getBoundingClientRect();
      if (at.bottom <= 0 || at.top >= window.innerHeight) {
        close();
      } else {
        place();
      }
    };
    document.addEventListener("scroll", follow, { capture: true, signal });
    window.addEventListener("resize", place, { signal });
    // An enter animation that ends, as of a dialog just opened, leaves the control where it stays.
    document.addEventListener("animationend", place, { capture: true, signal });
    // A control that stopped showing, as with its view or its dialog, or that was disabled, keeps no list. Anything else that
    // changes on the page can move it.
    const changes = new MutationObserver((records) => {
      if (records.every(({ target }) => list.contains(target))) {
        return;
      }
      if (!control.isConnected || control.matches(":disabled") || control.getClientRects().length === 0) {
        close();
      } else {
        place();
      }
    });
    changes.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "disabled", "open"] });
    signal.addEventListener("abort", () => changes.disconnect());
  }

  // So that the control keeps the focus, which the list closes without.
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("pointermove", (event) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>(".floating-list-option") : null;
    list.removeAttribute("data-keyboard");
    if (item !== null && item.getAttribute("aria-disabled") !== "true") {
      activate([...list.children].indexOf(item));
    }
  });
  list.addEventListener("click", (event) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>(".floating-list-option") : null;
    if (item !== null && item.getAttribute("aria-disabled") !== "true") {
      picked([...list.children].indexOf(item));
    }
  });

  return {
    isOpen: () => open !== null,
    open(shown, marked, keyboard) {
      close();
      // With nothing to offer, as while what it offers is being read, there is no list.
      if (shown.length === 0) {
        return;
      }
      open = new AbortController();
      rows = shown;
      chosen = marked;
      active = -1;
      draw();
      list.toggleAttribute("data-keyboard", keyboard);
      // The name of the control names the list too.
      for (const attribute of ["aria-label", "aria-labelledby"]) {
        const name = control.getAttribute(attribute);
        if (name !== null) {
          list.setAttribute(attribute, name);
        }
      }
      // A modal dialog is drawn over the whole page, so the list of a control in one goes in the dialog, or it would be under it.
      (control.closest("dialog[open]") ?? document.body).append(list);
      control.setAttribute("aria-expanded", "true");
      control.setAttribute("aria-controls", list.id);
      // The tooltip of the control would cover the list.
      dismissTooltip();
      place();
      titleCutNames();
      const first = rows[chosen] !== undefined && rows[chosen]!.disabled !== true ? chosen : (stepOption(rows, -1, "Home") ?? -1);
      activate(suggesting === undefined ? first : -1);
      reveal();
      watch(open.signal);
    },
    setRows(shown, marked) {
      if (open === null) {
        return;
      }
      if (shown.length === 0) {
        close();
        return;
      }
      const was = rows[active]?.value;
      const scrolled = list.scrollTop;
      rows = shown;
      chosen = marked;
      active = -1;
      draw();
      place();
      titleCutNames();
      list.scrollTop = scrolled;
      const still = rows.findIndex((row) => row.value === was && row.disabled !== true);
      activate(still >= 0 ? still : suggesting === undefined ? (stepOption(rows, -1, "Home") ?? -1) : -1);
    },
    move(key) {
      goTo(stepOption(rows, active, key));
    },
    unfocus() {
      activate(-1);
      list.scrollTop = 0;
    },
    type(char) {
      // A list with nothing to offer did not open.
      if (open === null) {
        return;
      }
      typed = typeText(typed, char, performance.now());
      goTo(typedOption(rows, active, typed.text));
    },
    isTyping: () => isTyping(typed, performance.now()),
    active: () => active,
    close,
  };
}

/**
 * What a menu opens at: the button it drops from, which a click on opens and closes it, or a point of the window, as of a right
 * click on the element `from` finds. Escape gives the focus back to the button, or to what `from` finds then, which is not the same
 * element when it was drawn again under the menu.
 */
export type MenuAnchor = { button: HTMLElement } | { x: number; y: number; from: () => HTMLElement | null };

export interface FloatingMenu {
  isOpen(): boolean;
  /**
   * Opens the menu at `anchor`, with the focus on `first`, or else on its first button that can take it, or, when none can, on the
   * menu itself.
   */
  open(anchor: MenuAnchor, first?: HTMLElement | null): void;
  /**
   * Runs `draw`, which draws the items again, or what they changed around the menu: it takes the focus from the menu for a moment
   * without the user leaving it. One can run inside another.
   */
  redraw(draw: () => void): void;
  close(): void;
}

/**
 * Makes `menu`, whose items are its buttons, open and close as every menu of gikli does. What an item does, and whether the menu
 * closes on it, is its owner's to say. With `rowSelector`, the items are in rows that match it, each with several: the up and down
 * keys go from row to row, and the left and right ones along a row.
 */
export function createFloatingMenu(menu: HTMLElement, rowSelector?: string): FloatingMenu {
  // So that it takes the focus when no item can, and closes as the focus leaves it.
  menu.tabIndex = -1;
  menu.hidden = true;

  /** What the menu is open at, and what ends what opening it listens to; null while it is closed. */
  let shown: { anchor: MenuAnchor; watching: AbortController } | null = null;
  let redrawing = false;

  const takers = (): HTMLButtonElement[] => [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];

  /** The item a key last took the focus to in a menu of rows, and the column it keeps, which its row may be too short for. */
  let stepped: { item: HTMLButtonElement; column: number } | null = null;

  /** The item `key` takes the focus to, null for a key that moves nothing. */
  function step(key: string): HTMLButtonElement | null {
    const items = takers();
    const focused = document.activeElement as HTMLButtonElement;
    if (rowSelector === undefined) {
      const to = stepItem(items.indexOf(focused), key, items.length);
      return to === null ? null : items[to]!;
    }
    const rows = [...menu.querySelectorAll<HTMLElement>(rowSelector)]
      .map((row) => items.filter((item) => row.contains(item)))
      .filter((row) => row.length > 0);
    const row = rows.findIndex((held) => held.includes(focused));
    const to = stepRowItem(
      rows.map((held) => held.length),
      row === -1 ? null : { row, column: stepped?.item === focused ? stepped.column : rows[row]!.indexOf(focused) },
      key,
    );
    if (to === null) {
      return null;
    }
    const held = rows[to.row]!;
    const item = held[Math.min(to.column, held.length - 1)]!;
    stepped = { item, column: to.column };
    return item;
  }

  /** Puts the menu where it shows whole, or scrolls, at its anchor. */
  function place(): void {
    if (shown === null) {
      return;
    }
    const { anchor } = shown;
    const before = { left: menu.style.left, top: menu.style.top };
    const gap = parseFloat(getComputedStyle(menu).getPropertyValue("--space-2"));
    const room = { width: window.innerWidth, height: window.innerHeight };
    // Measured where it has the whole window's width, so its size does not depend on where the last one was.
    menu.style.left = "0";
    menu.style.top = "0";
    const placed = () => {
      const size = { width: menu.offsetWidth, height: menu.scrollHeight };
      // It never covers its button, which the next click on closes it.
      return "button" in anchor ? placeList(anchor.button.getBoundingClientRect(), size, room, gap, true) : placeAtPoint(anchor, size, room, gap);
    };
    menu.style.maxHeight = `${placed().maxHeight}px`;
    // Measured again: a height that makes it scroll gives it a scrollbar, which widens it.
    const { left, top } = placed();
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    if (menu.style.left !== before.left || menu.style.top !== before.top) {
      followTooltip(menu);
    }
  }

  function close(): void {
    if (shown === null) {
      return;
    }
    const { anchor, watching } = shown;
    shown = null;
    watching.abort();
    dismissTooltip();
    menu.hidden = true;
    if ("button" in anchor) {
      anchor.button.setAttribute("aria-expanded", "false");
    }
  }

  // So that clicking in the menu does not take the focus from it, which would close it first.
  menu.addEventListener("mousedown", (event) => event.preventDefault());
  /** Closes the menu as the focus leaves it and the button it drops from. */
  function leave(event: FocusEvent): void {
    const to = event.relatedTarget;
    // The focus on the button leaves it open: the click that brought it there closes it.
    const stays =
      to instanceof Node && (menu.contains(to) || (shown !== null && "button" in shown.anchor && shown.anchor.button.contains(to)));
    if (!redrawing && !stays) {
      close();
    }
  }
  menu.addEventListener("focusout", leave);
  menu.addEventListener("keydown", (event) => {
    if (shown === null) {
      return;
    }
    if (event.key === "Escape") {
      const { anchor } = shown;
      const back = "button" in anchor ? anchor.button : anchor.from();
      // The menu takes it: nothing under it, as the branch selector or a file history, is left.
      event.preventDefault();
      event.stopPropagation();
      close();
      back?.focus();
      return;
    }
    const to = step(event.key);
    if (to !== null) {
      event.preventDefault();
      event.stopPropagation();
      to.focus();
    }
  });

  return {
    isOpen: () => shown !== null,
    open(anchor, first) {
      close();
      const watching = new AbortController();
      shown = { anchor, watching };
      menu.hidden = false;
      if ("button" in anchor) {
        anchor.button.setAttribute("aria-expanded", "true");
        // The focus can go to the button and from there to something else.
        anchor.button.addEventListener("focusout", leave, { signal: watching.signal });
      }
      place();
      (first ?? takers()[0] ?? menu).focus();
      window.addEventListener("resize", place, { signal: watching.signal });
      // The button moved, as in a row that scrolls: the menu goes with it. A scroll of the menu itself moves nothing.
      if ("button" in anchor) {
        const follow = (event: Event): void => {
          if (!(event.target instanceof Node && menu.contains(event.target))) {
            place();
          }
        };
        document.addEventListener("scroll", follow, { capture: true, signal: watching.signal });
      }
      // What it holds changed, as items that come or go while it is open: it can need another place.
      const changes = new MutationObserver(place);
      changes.observe(menu, { subtree: true, childList: true, characterData: true });
      watching.signal.addEventListener("abort", () => changes.disconnect());
    },
    redraw(draw) {
      const outer = redrawing;
      redrawing = true;
      try {
        draw();
      } finally {
        redrawing = outer;
      }
    },
    close,
  };
}
