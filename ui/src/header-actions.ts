// The actions of a view header, which are icon buttons in capsules (see View header in DESIGN.md): what the six headers share.

import { iconButton, type IconName } from "./icons";
import { t } from "./strings";
import { retitle } from "./tooltip";

/**
 * Makes `button` an icon-only action of a view header. `name` is its full name, with its ellipsis: its accessible name, and its
 * tooltip unless `title` says more. `keys` are the keys that run it too, as `aria-keyshortcuts` writes them.
 */
export function headerAction(button: HTMLButtonElement, symbol: IconName, name: string, options: { title?: string; keys?: string } = {}): void {
  iconButton(button, symbol, name);
  if (options.title !== undefined) {
    button.title = options.title;
  }
  if (options.keys !== undefined) {
    button.setAttribute("aria-keyshortcuts", options.keys);
  }
}

/** Gives the action `button` the accessible name `name` and the tooltip `title`, which are the same unless the tooltip says more. */
export function renameAction(button: HTMLButtonElement, name: string, title: string = name): void {
  button.setAttribute("aria-label", name);
  retitle(button, title);
}

/**
 * Makes `button` a toggle icon button, an option of what the view shows: `aria-pressed` says whether it is on. The function it
 * returns shows it on or off, and says so in the tooltip, which is `name` and "(on)" while it is.
 */
export function toggleAction(button: HTMLButtonElement, symbol: IconName, name: string, on = false): (on: boolean) => void {
  iconButton(button, symbol, name);
  const show = (pressed: boolean): void => {
    button.setAttribute("aria-pressed", String(pressed));
    retitle(button, pressed ? t("optionOn", { option: name }) : name);
  };
  show(on);
  return show;
}

/** A capsule of `buttons`: the group of actions a header pins at its right end. */
export function capsule(...buttons: HTMLElement[]): HTMLElement {
  const made = document.createElement("div");
  made.className = "capsule";
  made.append(...buttons);
  return made;
}
