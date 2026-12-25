// The one look of a list or a card with nothing to show: a fact, and under it a hint, if any (DESIGN.md, Empty states).
// `empty-states.ts` decides the words of each place; this draws them.

import { pathNodes } from "./dom";
import { textPieces, type EmptyState, type EmptyText } from "./empty-states";
import { icon } from "./icons";
import { t, type StringKey } from "./strings";

/** `full` for a card, in the middle of its room; `compact` for a pane, a message of a dialog or the Branch selector. */
export type EmptyStateSize = "full" | "compact";

/** Draws `state` at `size`, which tests find by `testId`, if given. */
export function emptyState(state: EmptyState, size: EmptyStateSize, testId?: string): HTMLElement {
  const view = document.createElement("div");
  view.className = `empty-state empty-state-${size}`;
  if (testId !== undefined) {
    view.dataset.testid = testId;
  }
  view.append(sentence("empty-state-fact", state.fact));
  if (state.hint !== null) {
    view.append(sentence("empty-state-hint", state.hint));
  }
  return view;
}

/** Draws the string `key`, a fact that needs no hint, as "No files changed.", at the compact size. */
export function plainFact(key: StringKey): HTMLElement {
  return emptyState({ fact: { key }, hint: null }, "compact");
}

/** A paragraph of `text`, its names and its action marked. */
function sentence(className: string, text: EmptyText): HTMLElement {
  const paragraph = document.createElement("p");
  paragraph.className = className;
  for (const piece of textPieces(text, (key) => t(key))) {
    if (piece.kind === "text") {
      paragraph.append(piece.text);
      continue;
    }
    const marked = document.createElement("span");
    if (piece.kind === "name") {
      marked.className = "empty-state-name";
      marked.append(...(piece.path ? pathNodes(piece.text) : [piece.text]));
    } else {
      marked.className = "empty-state-action";
      marked.append(icon(piece.icon), piece.text);
    }
    paragraph.append(marked);
  }
  return paragraph;
}
