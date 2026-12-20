// How a view opened over another is left: the back arrow first in its header, and Escape, which does the same.

import { iconButton } from "./icons";
import { isModalOpen } from "./modal-dialog";
import { t } from "./strings";
import { hidTooltip } from "./tooltip";

/** Makes `button` the back arrow of a view opened over another, whose tooltip names Escape. */
export function backButton(button: HTMLButtonElement): void {
  iconButton(button, "arrow-left", t("back"));
  button.title = t("backTooltip");
  button.setAttribute("aria-keyshortcuts", "Escape");
}

/**
 * Whether `event` is an Escape that goes back: one press, so a key held down does nothing more, that what has the focus did not
 * take first, as an open list, menu or modal dialog does, and that hid no tooltip.
 */
export function isBackEscape(event: KeyboardEvent): boolean {
  return event.key === "Escape" && !event.repeat && !event.defaultPrevented && !event.isComposing && !isModalOpen() && !hidTooltip(event);
}
