// The banner of an Operation in progress: a merge, rebase, revert or cherry-pick half done in the Repository in view, in every view
// of its Project tab, with its actions in the order the core gives them. The next step is the filled primary pill, Skip Commit a
// default button, and Abort a danger default one, since it throws away the resolution so far. It is a state, not news: it has no
// dismiss button, and it goes when the operation is over, whoever ended it. The core says what is half done and what it offers;
// what the banner says and which button is primary is decided in `operation-banner-text.ts`. This only draws them.

import type { OperationAction, OperationInProgress } from "./core";
import { icon } from "./icons";
import { bannerMessage, primaryAction } from "./operation-banner-text";
import { describeOperationAction } from "./operation-in-progress";
import { pathNodes } from "./dom";
import { t, type StringKey } from "./strings";

/** What the banner does when the user presses one of its buttons. */
export interface OperationBannerActions {
  /** Opens the conflicts dialog on the Repository, to resolve the files in conflict. */
  resolve(): void;
  /** Takes `action`, any but Resolve, on the operation. Settles once it is done, and disables the buttons until then. */
  take(action: OperationAction): Promise<void>;
  /** Asks whether to abort the operation, and answers whether the user confirmed. Nothing waits while the question is open. */
  confirmAbort(): Promise<boolean>;
}

/** The buttons that open a dialog or ask first, which say so with an ellipsis, as the name of their action does not. */
const ASKING_LABELS: Partial<Record<OperationAction, StringKey>> = {
  resolve: "operationBannerButtonResolve",
  abort: "operationBannerButtonAbort",
};

/** Gives each banner an id of its own: every open Project tab can hold one, and the ids of a page are one set. */
let drawn = 0;

/**
 * The banner of `operation`. `repository` is how the tab names its Repository, null where the Project holds one. It does not wait
 * by itself: the tab disables its buttons while one action is taken (see {@link setBannerBusy}), which keeps them disabled in a
 * banner drawn again meanwhile.
 */
export function operationBannerView(operation: OperationInProgress, repository: string | null, actions: OperationBannerActions): HTMLElement {
  const view = document.createElement("div");
  view.className = "notification";
  view.dataset.testid = "operation-banner";
  view.dataset.kind = operation.kind;
  view.dataset.tone = "warning";
  view.setAttribute("role", "group");
  const message = document.createElement("div");
  message.className = "notification-message";
  const text = document.createElement("p");
  text.id = `operation-banner-${++drawn}-message`;
  const said = bannerMessage(operation, repository);
  text.append(...pathNodes(t(said.key, { ...said.values, operation: t(said.noun) }), repository === null ? [] : [repository]));
  view.setAttribute("aria-labelledby", text.id);
  message.append(text);
  const primary = primaryAction(operation);
  const buttons = operation.actions.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = action === primary ? "button-primary" : action === "abort" ? "button-danger" : "";
    button.dataset.testid = "operation-banner-action";
    button.dataset.action = action;
    const asking = ASKING_LABELS[action];
    button.textContent = asking === undefined ? describeOperationAction(action) : t(asking);
    button.addEventListener("click", async () => {
      if (action === "resolve") {
        actions.resolve();
        return;
      }
      // Abort asks first, and changes nothing until the user confirms: the buttons keep what they are meanwhile, so that the focus
      // goes back to Abort when the question closes.
      if (action === "abort" && !(await actions.confirmAbort())) {
        return;
      }
      await actions.take(action);
    });
    return button;
  });
  const buttonRow = document.createElement("div");
  buttonRow.className = "notification-actions";
  buttonRow.append(...buttons);
  view.append(icon("triangle-alert"), message, buttonRow);
  return view;
}

/** Disables the buttons of `banner`, or enables them: every button waits while one action is taken. */
export function setBannerBusy(banner: HTMLElement, busy: boolean): void {
  for (const button of banner.querySelectorAll<HTMLButtonElement>("button")) {
    button.disabled = busy;
  }
}
