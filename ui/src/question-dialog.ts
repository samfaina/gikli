// The question gikli asks before an action that loses something, or that the user has to be sure of: a modal dialog that says what is
// lost and names it, with Cancel, which has the focus, and the action, its verb on the button. A question rather than a form: Enter on
// what it starts on confirms nothing, and there is no Ctrl+Enter. The caller takes the action once the user confirmed it.

import { pathNodes, showPaths } from "./dom";
import { createModalDialog, modalActions } from "./modal-dialog";
import type { PathText } from "./path-wrap";
import { t } from "./strings";

/** What a question asks. */
export interface Question {
  /** What it is about, which tests find it by. */
  about: string;
  title: string;
  /** What happens once confirmed, and what is lost with it. */
  explanation: string;
  /** The paths and branches the title and the explanation hold, which break across lines only as a path does. */
  paths?: string[];
  /** What goes, one by one, where it can be several. */
  items?: PathText[];
  /** The verb on the button that confirms. */
  action: string;
  /** Whether the action loses the user's work, or something on a remote: its button is the filled danger, and else a plain primary. */
  loses: boolean;
}

/** What the question returns when the user confirms it. */
const CONFIRMED = "confirmed";

/**
 * Asks `question` over the window, or over the Project tab that holds `from`, and answers true once the user confirmed. Cancel, Escape
 * and closing the window answer false; a tab that goes away with the question answers nothing, so nothing is done. The focus goes back
 * where it was, or to what `returnTo` finds when that is gone.
 */
export function ask(from: Element, question: Question, returnTo?: () => HTMLElement | null): Promise<boolean> {
  return new Promise((answer) => {
    const card = document.createElement("div");
    const title = document.createElement("h2");
    showPaths(title, question.title, question.paths ?? []);
    const explanation = document.createElement("p");
    showPaths(explanation, question.explanation, question.paths ?? []);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.dataset.testid = "question-cancel";
    cancel.textContent = t("questionCancel");
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = question.loses ? "button-danger button-primary" : "button-primary";
    confirm.dataset.testid = "question-confirm";
    confirm.textContent = question.action;
    card.append(title, explanation);
    const list = question.items === undefined ? null : itemList(question.items);
    if (list !== null) {
      card.append(list);
    }
    card.append(modalActions(cancel, confirm));

    const modal = createModalDialog("question-dialog", card, {
      title,
      description: explanation,
      closed: (returnValue) => {
        modal.dialog.remove();
        answer(returnValue === CONFIRMED);
      },
    });
    modal.dialog.dataset.about = question.about;
    if (list !== null) {
      // What goes is part of what the question says.
      list.id = `${explanation.id}-items`;
      modal.dialog.setAttribute("aria-describedby", `${explanation.id} ${list.id}`);
      list.setAttribute("aria-labelledby", explanation.id);
    }
    cancel.addEventListener("click", () => modal.close());
    confirm.addEventListener("click", () => modal.close(CONFIRMED));
    // In the tab, so that it shows only while the tab is in view and holds the line of its long operations, as its other dialogs do.
    (from.closest(".project-tab-part") ?? document.body).append(modal.dialog);
    modal.open(cancel, returnTo);
    if (list !== null && list.scrollHeight > list.clientHeight) {
      // In the tab order, so that the keyboard can scroll it.
      list.tabIndex = 0;
    }
  });
}

function itemList(items: PathText[]): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "modal-list modal-list-scroll";
  list.append(
    ...items.map(({ text, paths }) => {
      const item = document.createElement("li");
      item.dataset.testid = "question-item";
      item.append(...pathNodes(text, paths));
      return item;
    }),
  );
  return list;
}
