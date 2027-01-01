import { wrapPaths } from "./path-wrap";
import { t } from "./strings";

const onMac = navigator.platform.startsWith("Mac");

/** Whether this is a Mac, where shortcuts take Cmd instead of Ctrl. */
export function isMac(): boolean {
  return onMac;
}

/** Whether `event` has the key shortcuts take on this platform: Cmd on a Mac, and Ctrl elsewhere. */
export function hasShortcutKey(event: KeyboardEvent | MouseEvent): boolean {
  return onMac ? event.metaKey : event.ctrlKey;
}

/**
 * Whether `event` is the shortcut that runs the primary action of a form: Ctrl+Enter, or Cmd+Enter on a Mac, with no other key.
 * Enter alone keeps its meaning: it saves from a single-line field and adds a line in a multi-line one.
 */
export function isPrimaryActionShortcut(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    !event.isComposing &&
    hasShortcutKey(event) &&
    !event.shiftKey &&
    !event.altKey &&
    !(onMac ? event.ctrlKey : event.metaKey)
  );
}

/** Says on `button` that {@link isPrimaryActionShortcut} runs it: to assistive technology, and in its tooltip. */
export function announcePrimaryActionShortcut(button: HTMLButtonElement): void {
  button.setAttribute("aria-keyshortcuts", onMac ? "Meta+Enter" : "Control+Enter");
  button.title = t(onMac ? "shortcutPrimaryActionMac" : "shortcutPrimaryAction");
}

/** The last name of the path `root`: its folder, as a Repository is named where its whole path does not fit, or its file. */
export function folderName(root: string): string {
  return root.split(/[\\/]/).filter((piece) => piece !== "").pop() ?? root;
}

/**
 * `text` as nodes, in which each of `paths` that it holds breaks only after a `\` or a `/`, keeping the separator at the end of the
 * line: a `<wbr>` after each. The hyphens and spaces inside a folder name are in spans that do not wrap, as a browser would break
 * there too. With no `paths`, `text` is the path. Neither adds a character, so what the user selects and copies is `text`. A single
 * name longer than the line still breaks anywhere, by the `overflow-wrap: anywhere` of the element that shows it.
 */
export function pathNodes(text: string, paths: readonly string[] = [text]): Node[] {
  return wrapPaths(text, paths).map((piece) => {
    switch (piece.kind) {
      case "break":
        return document.createElement("wbr");
      case "joined": {
        const joined = document.createElement("span");
        joined.className = "path-joined";
        joined.textContent = piece.text;
        return joined;
      }
      case "text":
        return document.createTextNode(piece.text);
    }
  });
}

/**
 * Has `parent` hold `wanted` and nothing else, in that order. Those it already holds are not moved while their order is the same, so
 * the one the user is typing in keeps the focus, which `replaceChildren` would take.
 */
export function setChildren(parent: Element, wanted: readonly Element[]): void {
  for (const child of [...parent.children]) {
    if (!wanted.includes(child)) {
      child.remove();
    }
  }
  wanted.forEach((child, index) => {
    const there = parent.children[index] ?? null;
    if (there !== child) {
      parent.insertBefore(child, there);
    }
  });
}

/**
 * Shows `button` as waiting while `waiting`, for whoever presses it to do nothing then, and it keeps the focus it may have, which
 * `disabled` would take. As the Cancel of a dialog whose action runs, where the Cancel of the long operation is the live one, or a
 * button of the Repository selector's list whose change is not made yet.
 */
export function setWaiting(button: HTMLElement, waiting: boolean): void {
  if (waiting) {
    button.setAttribute("aria-disabled", "true");
  } else {
    button.removeAttribute("aria-disabled");
  }
}

/** Shows `text` in `parent`, as {@link pathNodes} draws it. */
export function showPaths(parent: Element, text: string, paths: readonly string[] = [text]): void {
  parent.replaceChildren(...pathNodes(text, paths));
}

/** A paragraph of `text`, which tests find by `testId`. */
export function line(testId: string, text: string): HTMLParagraphElement {
  const paragraph = document.createElement("p");
  paragraph.dataset.testid = testId;
  paragraph.textContent = text;
  return paragraph;
}

/**
 * Has `list`, which keeps the focus, point assistive technology at `row`, its selected row, which has an id, so that it is
 * announced as the arrow keys choose it; at none when `row` is undefined, as while the selected row is not drawn.
 */
export function pointAt(list: HTMLElement, row: HTMLElement | undefined): void {
  if (row === undefined) {
    list.removeAttribute("aria-activedescendant");
  } else {
    list.setAttribute("aria-activedescendant", row.id);
  }
}

/** The elements in `root` the Tab key stops at, in the order it does: shown, enabled, and not taken out of the order. */
export function tabStops(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [tabindex], [contenteditable="true"]')].filter(
    (found) => found.tabIndex >= 0 && !(found as HTMLButtonElement).disabled && found.getClientRects().length > 0,
  );
}

/** The element of index.html with this id. */
export function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`missing #${id} in index.html`);
  }
  return found as T;
}

/** Finds an element of one copy of templates of index.html by the id it has in index.html. */
export type Elements = <T extends HTMLElement>(id: string) => T;

/** The attributes that name other elements by their ids, separated by spaces. */
const ID_REFERENCES = [
  "for",
  "form",
  "list",
  "headers",
  "popovertarget",
  "commandfor",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
];

/**
 * A copy of the content of each template of index.html named in `templates`, and what finds its elements by the ids they have
 * there. Each id in the copy starts with `prefix`, as do the references to it, so that several copies can be in the page at once
 * and a label or a list of one never points into another.
 */
export function copyTemplates(prefix: string, ...templates: string[]): { copies: DocumentFragment[]; element: Elements } {
  const copies = templates.map((id) => element<HTMLTemplateElement>(id).content.cloneNode(true) as DocumentFragment);
  const byId = new Map<string, HTMLElement>();
  for (const copy of copies) {
    for (const found of copy.querySelectorAll<HTMLElement>("[id]")) {
      byId.set(found.id, found);
    }
  }
  for (const [id, found] of byId) {
    found.id = prefix + id;
  }
  for (const copy of copies) {
    for (const attribute of ID_REFERENCES) {
      for (const referring of copy.querySelectorAll(`[${attribute}]`)) {
        const ids = referring.getAttribute(attribute)!.split(/\s+/);
        referring.setAttribute(attribute, ids.map((id) => (byId.has(id) ? prefix + id : id)).join(" "));
      }
    }
  }
  return {
    copies,
    element: <T extends HTMLElement>(id: string): T => {
      const found = byId.get(id);
      if (found === undefined) {
        throw new Error(`missing #${id} in the templates ${templates.join(", ")} of index.html`);
      }
      return found as T;
    },
  };
}

/** The milliseconds a duration token of the stylesheet gives, as `400ms`; none when it gives none. */
export function tokenMs(name: string): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const amount = parseFloat(value);
  if (Number.isNaN(amount)) {
    return 0;
  }
  return value.endsWith("ms") ? amount : amount * 1000;
}
