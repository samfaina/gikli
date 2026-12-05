// The question on closing a Project tab while long operations run in its Project: cancel them and close the tab, or keep the
// tab. When one of them cannot be cancelled, as when git runs inside WSL, the question says so and offers only to keep the tab.
// It is a modal dialog in the middle of the window: it takes the focus, holds it until it closes, closes with Escape, which
// keeps the tab, and gives the focus back where it was. It follows the operations while it is open: once none runs, nothing is
// left to ask, and the tab closes as the user asked.

import type { LongOperation, RunningOperation } from "./core";
import { element } from "./dom";
import { t } from "./strings";

export interface CloseTabDialog {
  /**
   * Asks whether to cancel what `running` gives, the long operations in the Project named `name`, each in the words `describe`
   * gives it, and close its tab. Resolves to true to close it, and to false to keep it. One question shows at a time: asking
   * while one is open waits for its answer.
   */
  ask(name: string, running: () => RunningOperation[], describe: (operation: LongOperation) => string): Promise<boolean>;
  /** Shows again what the open question is about, as after an operation started or finished. */
  refresh(): void;
  /** Whether the question is open, which holds every other action of the window. */
  isOpen(): boolean;
}

export function createCloseTabDialog(): CloseTabDialog {
  const dialog = element<HTMLDialogElement>("close-tab-dialog");
  const title = element<HTMLElement>("close-tab-title");
  const explanation = element<HTMLElement>("close-tab-explanation");
  const list = element<HTMLElement>("close-tab-operations");
  const keepButton = element<HTMLButtonElement>("close-tab-keep");
  const cancelButton = element<HTMLButtonElement>("close-tab-cancel-operations");

  keepButton.textContent = t("closeTabKeep");
  keepButton.addEventListener("click", () => dialog.close(KEEP));
  cancelButton.addEventListener("click", () => dialog.close(CLOSE));

  /** What the open question is about, and what takes its answer once the dialog closes, by a button or by Escape. */
  let asked: {
    name: string;
    running: () => RunningOperation[];
    describe: (operation: LongOperation) => string;
    answer: (close: boolean) => void;
  } | null = null;
  /** The questions asked, each after the one before it is answered. */
  let queue: Promise<unknown> = Promise.resolve();
  /** What had the focus before the question, which takes it back. */
  let focusBefore: Element | null = null;

  dialog.addEventListener("close", () => {
    const answered = asked;
    asked = null;
    if (focusBefore instanceof HTMLElement && focusBefore.isConnected) {
      focusBefore.focus();
    }
    focusBefore = null;
    answered?.answer(dialog.returnValue === CLOSE);
  });

  /** Shows what the open question is about now. Says false, and shows nothing, once no operation runs. */
  function show(): boolean {
    if (asked === null) {
      return false;
    }
    const { name, describe } = asked;
    const running = asked.running();
    if (running.length === 0) {
      return false;
    }
    const one = running.length === 1;
    const cancellable = running.every((operation) => operation.cancellable);
    const someCancellable = running.some((operation) => operation.cancellable);
    title.textContent = t(cancellable ? "closeTabTitle" : "closeTabBusyTitle", { name });
    explanation.textContent = t(
      cancellable
        ? one
          ? "closeTabRunningOne"
          : "closeTabRunningMany"
        : one
          ? "closeTabNotCancellableOne"
          : someCancellable
            ? "closeTabNotCancellableSome"
            : "closeTabNotCancellableMany",
      { name },
    );
    list.replaceChildren(
      ...running.map(({ operation, cancellable: canCancel }) => {
        const item = document.createElement("li");
        item.dataset.testid = "close-tab-operation";
        const described = describe(operation);
        // Among others that can be cancelled, the ones that cannot say so.
        item.textContent = canCancel || !someCancellable ? described : t("closeTabNotCancellableItem", { operation: described });
        return item;
      }),
    );
    // A cancel that cannot happen is never offered: keeping the tab is then the one action, and the primary one.
    cancelButton.hidden = !cancellable;
    cancelButton.textContent = t(one ? "closeTabCancelOne" : "closeTabCancelMany");
    keepButton.className = cancellable ? "" : "button-primary";
    return true;
  }

  /** Asks now, the dialog being closed: see {@link CloseTabDialog.ask}. */
  function askNow(name: string, running: () => RunningOperation[], describe: (operation: LongOperation) => string): Promise<boolean> {
    return new Promise((resolve) => {
      asked = { name, running, describe, answer: resolve };
      if (!show()) {
        asked = null;
        resolve(true);
        return;
      }
      focusBefore = document.activeElement;
      dialog.returnValue = KEEP;
      dialog.showModal();
      // Keeping the tab has the focus, so a stray Enter does not cancel anything.
      keepButton.focus();
    });
  }

  return {
    ask(name, running, describe) {
      const turn = queue.then(() => askNow(name, running, describe));
      queue = turn;
      return turn;
    },
    refresh() {
      if (dialog.open && !show()) {
        // Nothing runs any more, so nothing is left to cancel: the tab closes, as the user asked.
        dialog.close(CLOSE);
      }
    },
    isOpen: () => dialog.open,
  };
}

/** The dialog's return value when the user keeps the tab, as Escape does too. */
const KEEP = "keep";
/** The dialog's return value when the user cancels the operations and closes the tab, or when nothing runs any more. */
const CLOSE = "close";
