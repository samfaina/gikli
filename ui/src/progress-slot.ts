// The progress of the long operations at the right end of a row that keeps its height whatever shows: the Status area's row in the
// foot of the window, and the line a modal dialog of a Project tab keeps above its actions. One operation shows on one line, its
// words a button that opens the list of the running operations; several show as a count and one bar, which opens the same list,
// over the views. Which operations show, and when, is decided elsewhere (progress-timeline.ts); this draws what it is given.
//
// The row of an operation is changed in place while it runs, so that its Cancel keeps the focus and the pointer. The slot is no
// live region: what a screen reader is told is said beside it (operation-announcements.ts).

import type { RunningOperation } from "./core";
import { pathNodes } from "./dom";
import type { PathText } from "./path-wrap";
import { summaryBar, type ProgressPhase } from "./progress-timeline";
import { t } from "./strings";

/** An operation the slot shows, in the group `group` of the slot, with how it stands and the words that say what it does. */
export interface SlotEntry {
  operation: RunningOperation;
  phase: ProgressPhase;
  /** The index in the groups the slot was made with. */
  group: number;
  words: PathText;
  /** Whether the user pressed its Cancel and it has not finished yet. */
  cancelling: boolean;
}

/** A group of operations in the slot, as the tab's or the window's, which tests tell apart by `testid`. */
export interface SlotGroupSpec {
  testid: string;
  /** What names the group for assistive technology; none when the group is no landmark of its own. */
  label?: string;
}

export interface ProgressSlot {
  /** Shows `entries`, in the order they come, in place of what it showed. */
  draw(entries: SlotEntry[]): void;
  /** Closes the list and lets go of what it listens to on the page, as the slot goes away. */
  dispose(): void;
}

/** How many slots were made, so that each has ids of its own. */
let slotsMade = 0;

/** Keeps whole in the tooltip of `button` the path its operation names, which may hold spaces. */
function nameWhole(button: HTMLButtonElement, path: string | undefined): void {
  if (path !== undefined) {
    button.dataset.tooltipNamed = path;
  }
}

/** Names `button`, the Cancel of the operation `name` of `paths`, and shows it waits while `cancelling`. */
export function showCancel(button: HTMLButtonElement, name: string, paths: readonly string[], cancelling: boolean): void {
  // Named after its operation, so it is not taken for the Cancel of a dialog it shows in. Set only when the name changes,
  // as the tooltip moves the title aside while the pointer rests on the button.
  const named = t("operationCancelNamed", { operation: name });
  if (button.getAttribute("aria-label") !== named) {
    button.setAttribute("aria-label", named);
    nameWhole(button, paths[0]);
    button.title = named;
  }
  // Not `disabled`, which would take the focus from the button the user just pressed.
  if (cancelling) {
    button.setAttribute("aria-disabled", "true");
  } else {
    button.removeAttribute("aria-disabled");
  }
}

/** The row of one operation, in one of the two layouts it has in the slot. */
interface SlotRow {
  element: HTMLElement;
  /** What opens the list: the words of an inline row, none in the list. */
  opener: HTMLButtonElement | null;
  update(entry: SlotEntry): void;
  setExpanded(open: boolean): void;
}

type Layout = "inline" | "list";

/** The row of `operation`, whose words take the id `textId`, whose Cancel calls `onCancel` and whose words open the list with `onOpen`. */
function createSlotRow(layout: Layout, { cancellable }: RunningOperation, textId: string, onCancel: () => void, onOpen: () => void): SlotRow {
  const item = document.createElement("div");
  item.className = "operation";
  item.dataset.testid = "operation";
  item.dataset.layout = layout;
  // In the line the words are a button; in the list, where it is already open, they are plain text a click leaves alone.
  const what = document.createElement(layout === "inline" ? "button" : "div");
  what.className = layout === "inline" ? "operation-words button-ghost" : "operation-what";
  let opener: HTMLButtonElement | null = null;
  if (what instanceof HTMLButtonElement) {
    opener = what;
    what.type = "button";
    what.setAttribute("aria-haspopup", "dialog");
    what.addEventListener("click", onOpen);
  } else {
    // Where the focus goes when its Cancel goes: not a stop of the Tab key.
    what.tabIndex = -1;
  }
  const text = document.createElement("span");
  text.id = textId;
  text.className = "operation-text";
  what.append(text);
  const percent = document.createElement("span");
  percent.className = "operation-percent";
  const bar = document.createElement("progress");
  bar.max = 100;
  bar.setAttribute("aria-labelledby", textId);
  item.append(what, percent, bar);
  let waiting: HTMLElement | null = null;
  let cancelButton: HTMLButtonElement | null = null;
  if (cancellable) {
    cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "button-ghost";
    cancelButton.dataset.testid = "cancel-operation";
    cancelButton.textContent = t("operationCancel");
    cancelButton.addEventListener("click", onCancel);
    item.append(cancelButton);
  }
  /** What the words said last, so that they are drawn again only when they change. */
  let said = "";
  return {
    element: item,
    opener,
    setExpanded(open) {
      opener?.setAttribute("aria-expanded", String(open));
    },
    update({ operation: { progress, hook }, phase, words, cancelling }) {
      const name = words.text;
      const running = phase === "running";
      let sentence: string;
      if (!running) {
        sentence = t(phase === "cancelled" ? "operationCancelled" : "operationEnded", { operation: name });
      } else if (progress === null) {
        sentence = t("operationStarting", { operation: name });
      } else {
        sentence = t("operationProgress", { operation: name, phase: progress.phase });
      }
      if (said !== sentence) {
        said = sentence;
        // On one line, cut by an ellipsis, a path has no place to break; in the list it breaks after a separator (The Path Rule).
        text.replaceChildren(...(layout === "inline" ? [document.createTextNode(sentence)] : pathNodes(sentence, words.paths)));
      }
      // The tooltip of the words says them whole, as the line cuts them with an ellipsis.
      if (opener !== null && opener.title !== name) {
        nameWhole(opener, words.paths[0]);
        opener.title = name;
      }
      percent.hidden = !running || progress === null;
      if (!percent.hidden) {
        // The percent is a figure that changes while the user watches, so it is a part of its own (see The Tabular Rule in DESIGN.md).
        percent.textContent = t("operationPercent", { percent: String(progress!.percent) });
      }
      // The bar of an operation that ended stands still where it was.
      bar.toggleAttribute("data-held", !running);
      if (running) {
        if (progress === null) {
          bar.removeAttribute("value");
        } else {
          bar.value = progress.percent;
        }
      }
      const hooked = running && hook !== null;
      what.toggleAttribute("data-hooked", hooked);
      if (!hooked) {
        waiting?.remove();
        waiting = null;
      } else {
        if (waiting === null) {
          waiting = document.createElement("span");
          waiting.dataset.testid = "operation-hook";
          waiting.className = "operation-hook";
          what.append(waiting);
        }
        const hookText = t("operationWaitingOnHook", { hook });
        if (waiting.textContent !== hookText) {
          waiting.textContent = hookText;
        }
      }
      if (cancelButton === null) {
        return;
      }
      if (!running) {
        // Its Cancel has nothing to cancel any more. If it held the focus, the focus goes to the words. It keeps its room, unseen,
        // so that the rest of the line does not move while the end is read.
        if (cancelButton.dataset.gone === undefined) {
          const hadFocus = document.activeElement === cancelButton;
          cancelButton.dataset.gone = "";
          if (hadFocus) {
            what.focus();
          }
        }
        return;
      }
      showCancel(cancelButton, name, words.paths, cancelling);
    },
  };
}

/**
 * Makes `root` the progress slot of `groups`: it holds one line for what runs, and the list of the running operations that the
 * line opens. `cancel` is called with the id of the operation whose Cancel was pressed.
 */
export function createProgressSlot(root: HTMLElement, groups: SlotGroupSpec[], cancel: (id: number) => void): ProgressSlot {
  const made = ++slotsMade;
  const listId = `progress-list-${made}`;
  let textsMade = 0;
  root.classList.add("progress-slot");

  const line = document.createElement("div");
  line.className = "progress-line";
  const summary = document.createElement("div");
  summary.className = "progress-summary";
  summary.hidden = true;
  const summaryButton = document.createElement("button");
  summaryButton.type = "button";
  summaryButton.className = "progress-summary-button";
  summaryButton.dataset.testid = "operations-summary";
  summaryButton.setAttribute("aria-haspopup", "dialog");
  summaryButton.setAttribute("aria-controls", listId);
  const summaryBarElement = document.createElement("progress");
  summaryBarElement.max = 100;
  summaryBarElement.setAttribute("aria-hidden", "true");
  summary.append(summaryButton, summaryBarElement);

  const makeGroup = ({ testid, label }: SlotGroupSpec): HTMLElement => {
    const group = document.createElement("div");
    group.className = "operation-group";
    group.dataset.testid = testid;
    if (label !== undefined) {
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", label);
    }
    group.hidden = true;
    return group;
  };
  const lineGroups = groups.map(makeGroup);
  line.append(...lineGroups, summary);

  const list = document.createElement("div");
  list.id = listId;
  list.className = "progress-list";
  list.dataset.testid = "operations-list";
  list.setAttribute("role", "dialog");
  list.setAttribute("aria-label", t("operationsTitle"));
  list.tabIndex = -1;
  list.hidden = true;
  const listTitle = document.createElement("h2");
  listTitle.className = "group-header progress-list-title";
  listTitle.textContent = t("operationsTitle");
  const listRows = document.createElement("div");
  listRows.className = "progress-list-rows";
  const listGroups = groups.map(makeGroup);
  listRows.append(...listGroups);
  list.append(listTitle, listRows);
  root.append(line, list);

  /** The rows of the line and of the list, by the id of their operation. */
  const lineRows = new Map<number, SlotRow>();
  const openRows = new Map<number, SlotRow>();
  let entries: SlotEntry[] = [];
  let open = false;

  /** What opens the list now, and gets the focus back when it closes. */
  function opener(): HTMLElement | null {
    if (!summary.hidden) {
      return summaryButton;
    }
    return [...lineRows.values()][0]?.opener ?? null;
  }

  function setOpen(shown: boolean): void {
    open = shown;
    list.hidden = !shown;
    summaryButton.setAttribute("aria-expanded", String(shown));
    lineRows.forEach((row) => row.setExpanded(shown));
    if (shown) {
      document.addEventListener("pointerdown", pressedOutside, true);
      document.addEventListener("keydown", pressedEscape, true);
      window.addEventListener("resize", placeList);
    } else {
      document.removeEventListener("pointerdown", pressedOutside, true);
      document.removeEventListener("keydown", pressedEscape, true);
      window.removeEventListener("resize", placeList);
    }
  }

  function openList(): void {
    if (entries.length === 0) {
      return;
    }
    setOpen(true);
    drawList();
    placeList();
    list.focus();
  }

  /** Closes the list; the focus goes back to what opened it when it was in the list. */
  function closeList(): void {
    if (!open) {
      return;
    }
    const held = document.activeElement;
    const inside = held === null || held === document.body || list.contains(held);
    setOpen(false);
    openRows.forEach((row) => row.element.remove());
    openRows.clear();
    if (inside) {
      opener()?.focus();
    }
  }

  /** Puts the list over the views, above the slot and at its right edge; in a dialog, as wide as the line. */
  function placeList(): void {
    const slot = root.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(list).getPropertyValue("--space-2"));
    // At the right edge of what the slot holds, not of its padding.
    const edge = slot.right - parseFloat(getComputedStyle(root).paddingRight);
    list.style.right = `${document.documentElement.clientWidth - edge}px`;
    list.style.bottom = `${document.documentElement.clientHeight - slot.top + gap}px`;
    list.style.width = root.classList.contains("progress-slot-dialog") ? `${slot.width}px` : "";
  }

  function toggleList(): void {
    if (open) {
      closeList();
    } else {
      openList();
    }
  }

  function pressedOutside(event: PointerEvent): void {
    if (event.target instanceof Node && !root.contains(event.target)) {
      closeList();
    }
  }

  /** Escape closes the list wherever the focus is, as it may be on the page once the row that had it left. */
  function pressedEscape(event: KeyboardEvent): void {
    if (event.key === "Escape" && !event.isComposing) {
      // Before a modal dialog takes it, which would do what its safest action does.
      event.preventDefault();
      event.stopPropagation();
      closeList();
    }
  }

  summaryButton.addEventListener("click", toggleList);

  /** Makes the rows in `container`, in `rows`, those of `wanted`: new ones put in, the ones that go taken out, the others kept in place. */
  function reconcile(layout: Layout, containers: HTMLElement[], rows: Map<number, SlotRow>, wanted: SlotEntry[]): void {
    for (const [id, row] of rows) {
      if (!wanted.some(({ operation }) => operation.id === id)) {
        row.element.remove();
        rows.delete(id);
      }
    }
    const placed = containers.map(() => 0);
    for (const entry of wanted) {
      const { operation } = entry;
      let row = rows.get(operation.id);
      if (row === undefined) {
        row = createSlotRow(layout, operation, `progress-text-${made}-${++textsMade}`, () => cancel(operation.id), toggleList);
        row.setExpanded(open);
        rows.set(operation.id, row);
      }
      const container = containers[entry.group]!;
      // Only a new row is put in: the others keep their order, and moving one would take the focus from its Cancel.
      const at = placed[entry.group]!++;
      if (container.children[at] !== row.element) {
        container.insertBefore(row.element, container.children[at] ?? null);
      }
      row.update(entry);
    }
    containers.forEach((container) => {
      container.hidden = container.children.length === 0;
    });
  }

  function drawList(): void {
    reconcile("list", listGroups, openRows, entries);
  }

  return {
    dispose() {
      if (open) {
        setOpen(false);
        openRows.forEach((row) => row.element.remove());
        openRows.clear();
      }
    },
    draw(shown) {
      entries = shown;
      const mode = shown.length === 0 ? "none" : shown.length === 1 ? "one" : "several";
      root.dataset.mode = mode;
      reconcile("inline", lineGroups, lineRows, mode === "one" ? shown : []);
      summary.hidden = mode !== "several";
      if (mode === "several") {
        const running = shown.filter(({ phase }) => phase === "running");
        const text = t("operationsRunning", { count: String(shown.length) });
        if (summaryButton.textContent !== text) {
          summaryButton.textContent = text;
        }
        const value = summaryBar(running.map(({ operation }) => operation.progress));
        summaryBarElement.toggleAttribute("data-held", running.length === 0);
        if (value === null || running.length === 0) {
          summaryBarElement.removeAttribute("value");
        } else {
          summaryBarElement.value = value;
        }
      }
      if (shown.length === 0) {
        closeList();
      } else if (open) {
        drawList();
      }
    },
  };
}
