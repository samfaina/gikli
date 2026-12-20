// The list of choices that floats beside a control, drawn by gikli with the look of its menus: where it opens, when it closes, and
// how the keys move in it. The control keeps the focus and names the option in focus with aria-activedescendant, so a text field
// can open one as a select does, or to suggest values. In a modal dialog the list goes inside the dialog, to show over it, and no card cuts it off. What
// decides which option a key goes to is in `list-step.ts`, and where the list goes in `list-place.ts`.

import { icon } from "./icons";
import { placeList } from "./list-place";
import { isTyping, stepOption, typedOption, typeText, type ListedOption, type Typed } from "./list-step";
import { dismissTooltip } from "./tooltip";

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
        label.parentElement!.title = label.textContent!;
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
