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

/** The last folder of the path `root`, as a Repository is named where its whole path does not fit. */
export function folderName(root: string): string {
  return root.split(/[\\/]/).filter((piece) => piece !== "").pop() ?? root;
}

/** A paragraph of `text`, which tests find by `testId`. */
export function line(testId: string, text: string): HTMLParagraphElement {
  const paragraph = document.createElement("p");
  paragraph.dataset.testid = testId;
  paragraph.textContent = text;
  return paragraph;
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
