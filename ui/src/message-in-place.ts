// The one look of a message in place: what a view, a dialog or the window says where it happened, as why something failed or what to
// know before going on (DESIGN.md, Messages in place). Its ground and its text are the same whatever it says; its tone is in its icon,
// and in a word before the text for a screen reader. `failures.ts` says in one why something failed.

import { icon, type IconName } from "./icons";
import { t, type StringKey } from "./strings";

/** How much a message, or a notice, asks of the user: news, something to know or do before work goes on as usual, or a failure. */
export type Tone = "info" | "warning" | "error";

/** The icon of each tone, whose shape alone tells it. */
export const TONE_ICONS: Record<Tone, IconName> = { info: "info", warning: "triangle-alert", error: "circle-x" };

const TONE_WORDS: Record<Tone, StringKey> = { info: "toneInfo", warning: "toneWarning", error: "toneError" };

/** A message of `tone` that says `content`, a text as a paragraph. Put it where the message goes, which is what reads it out. */
export function messageInPlace(tone: Tone, ...content: (HTMLElement | string)[]): HTMLElement {
  const view = document.createElement("div");
  view.className = "message";
  const word = document.createElement("span");
  word.className = "message-tone visually-hidden";
  const body = document.createElement("div");
  body.className = "message-body";
  body.append(
    ...content.map((part) => {
      if (typeof part !== "string") {
        return part;
      }
      const text = document.createElement("p");
      text.textContent = part;
      return text;
    }),
  );
  view.append(icon(TONE_ICONS[tone]), word, body);
  setMessageTone(view, tone);
  return view;
}

/** Gives `message` another tone, as one whose failure is over. */
export function setMessageTone(message: HTMLElement, tone: Tone): void {
  message.dataset.tone = tone;
  message.querySelector(":scope > .icon")!.replaceWith(icon(TONE_ICONS[tone]));
  message.querySelector(":scope > .message-tone")!.textContent = `${t(TONE_WORDS[tone])} `;
}

/** The actions of a message, or of a notice, in a row under what it says. */
export function messageActions(...buttons: HTMLButtonElement[]): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "message-actions";
  actions.append(...buttons);
  return actions;
}
