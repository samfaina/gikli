// The question on closing a Project tab while long operations run in its Project, and on closing the window while some that cannot
// be cancelled run in the window's own Operation strip. When every operation can be cancelled, the question offers to cancel them and
// close, or to keep the tab. When one cannot, as when git runs inside WSL, closing leaves it running, and the question says what
// becomes of it. It is a modal dialog in the middle of the window: it takes the focus, holds it until it closes, closes with Escape,
// which keeps the tab or the window, and gives the focus back where it was. It follows the operations while it is open: once none
// runs, nothing is left to ask, and the tab, or the window, closes as the user asked.

import type { LongOperation, RunningOperation } from "./core";
import { element, pathNodes } from "./dom";
import { modalDialog } from "./modal-dialog";
import type { PathText } from "./path-wrap";
import { t, type StringKey } from "./strings";

/** What the question is about. */
export type CloseQuestion =
  /** Closing the tab of the Project named `name`; `closingWindow` when it is one of the tabs the closing window goes through. */
  | { about: "tab"; name: string; closingWindow: boolean }
  /** Closing the window, once every tab closed, while operations that cannot be cancelled run in the window's own strip. */
  | { about: "window" };

export interface CloseTabDialog {
  /**
   * Asks `question` about what `running` gives, each long operation in the words `describe` gives it. Resolves to true to close
   * the tab, or the window, and to false to keep it. One question shows at a time: asking while one is open waits for its answer.
   */
  ask(question: CloseQuestion, running: () => RunningOperation[], describe: (operation: LongOperation) => PathText): Promise<boolean>;
  /** Shows again what the open question is about, as after an operation started or finished. */
  refresh(): void;
  /** Whether the question is open, which holds every other action of the window. */
  isOpen(): boolean;
}

/** How the open question reads and what its actions look like, which depend on what runs and on what the question is about. */
interface Wording {
  title: string;
  explanation: StringKey;
  keep: StringKey;
  close: StringKey;
  /** Whether keeping is the primary action, as when closing cancels nothing; else it is a default button. */
  keepIsPrimary: boolean;
  /** Whether closing is the filled danger, as when it cancels something. */
  closeIsDanger: boolean;
}

/** The wording of `question` for `running`, which is not empty. */
function wordingOf(question: CloseQuestion, running: RunningOperation[]): Wording {
  const one = running.length === 1;
  if (question.about === "window") {
    // Only what cannot be cancelled is asked about, so closing cancels nothing: keeping the window is the primary action.
    return {
      title: t("closeWindowTitle"),
      explanation: one ? "closeWindowRunningOne" : "closeWindowRunningMany",
      keep: "closeWindowKeep",
      close: "closeWindowClose",
      keepIsPrimary: true,
      closeIsDanger: false,
    };
  }
  const title = t("closeTabTitle", { name: question.name });
  if (running.every((operation) => operation.cancellable)) {
    return {
      title,
      explanation: one ? "closeTabRunningOne" : "closeTabRunningMany",
      keep: "closeTabKeep",
      close: one ? "closeTabCancelOne" : "closeTabCancelMany",
      keepIsPrimary: false,
      closeIsDanger: true,
    };
  }
  const someCancellable = running.some((operation) => operation.cancellable);
  const { closingWindow } = question;
  const explanation: StringKey = someCancellable
    ? closingWindow
      ? "closingWindowLeaveSome"
      : "closeTabLeaveSome"
    : one
      ? closingWindow
        ? "closingWindowLeaveOne"
        : "closeTabLeaveOne"
      : closingWindow
        ? "closingWindowLeaveMany"
        : "closeTabLeaveMany";
  // Closing leaves what cannot be cancelled running, and cancels the rest: it is the danger only when there is a rest.
  return { title, explanation, keep: "closeTabKeep", close: "closeTabClose", keepIsPrimary: !someCancellable, closeIsDanger: someCancellable };
}

export function createCloseTabDialog(): CloseTabDialog {
  const dialog = element<HTMLDialogElement>("close-tab-dialog");
  const title = element<HTMLElement>("close-tab-title");
  const explanation = element<HTMLElement>("close-tab-explanation");
  const list = element<HTMLElement>("close-tab-operations");
  const keepButton = element<HTMLButtonElement>("close-tab-keep");
  const closeButton = element<HTMLButtonElement>("close-tab-cancel-operations");

  keepButton.addEventListener("click", () => modal.close(KEEP));
  closeButton.addEventListener("click", () => modal.close(CLOSE));

  /** What the open question is about, and what takes its answer once the dialog closes, by a button or by Escape. */
  let asked: {
    question: CloseQuestion;
    running: () => RunningOperation[];
    describe: (operation: LongOperation) => PathText;
    answer: (close: boolean) => void;
  } | null = null;
  /** The questions asked, each after the one before it is answered. */
  let queue: Promise<unknown> = Promise.resolve();
  const modal = modalDialog(dialog, (returnValue) => {
    const answered = asked;
    asked = null;
    answered?.answer(returnValue === CLOSE);
  });

  /** Shows what the open question is about now. Says false, and shows nothing, once no operation runs. */
  function show(): boolean {
    if (asked === null) {
      return false;
    }
    const { question, describe } = asked;
    const running = asked.running();
    if (running.length === 0) {
      return false;
    }
    const wording = wordingOf(question, running);
    const someCancellable = running.some((operation) => operation.cancellable);
    title.textContent = wording.title;
    explanation.textContent = t(wording.explanation, question.about === "tab" ? { name: question.name } : {});
    list.replaceChildren(
      ...running.map(({ operation, cancellable }) => {
        const item = document.createElement("li");
        item.dataset.testid = "close-tab-operation";
        const described = describe(operation);
        // Among others that can be cancelled, the ones that cannot say so.
        const said =
          cancellable || !someCancellable ? described.text : t("closeTabNotCancellableItem", { operation: described.text });
        item.append(...pathNodes(said, described.paths));
        return item;
      }),
    );
    // No cancel that cannot happen is offered: closing cancels only what can be cancelled, and leaves the rest running.
    keepButton.textContent = t(wording.keep);
    keepButton.className = wording.keepIsPrimary ? "button-primary" : "";
    closeButton.textContent = t(wording.close);
    closeButton.className = wording.closeIsDanger ? "button-primary button-danger" : "";
    return true;
  }

  /** Asks now, the dialog being closed: see {@link CloseTabDialog.ask}. */
  function askNow(
    question: CloseQuestion,
    running: () => RunningOperation[],
    describe: (operation: LongOperation) => PathText,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      asked = { question, running, describe, answer: resolve };
      if (!show()) {
        asked = null;
        resolve(true);
        return;
      }
      dialog.returnValue = KEEP;
      // Keeping the tab, or the window, has the focus, so a stray Enter does not close anything.
      modal.open(keepButton);
    });
  }

  return {
    ask(question, running, describe) {
      const turn = queue.then(() => askNow(question, running, describe));
      queue = turn;
      return turn;
    },
    refresh() {
      if (dialog.open && !show()) {
        // Nothing runs any more, so nothing is left to ask: the tab, or the window, closes, as the user asked.
        modal.close(CLOSE);
      }
    },
    isOpen: modal.isOpen,
  };
}

/** The dialog's return value when the user keeps the tab or the window, as Escape does too. */
const KEEP = "keep";
/** The dialog's return value when the user closes, or when nothing runs any more. */
const CLOSE = "close";
