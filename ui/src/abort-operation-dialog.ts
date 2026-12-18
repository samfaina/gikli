// The question Abort asks first, for every kind of Operation in progress: it names the operation and says what is lost, and offers
// Cancel, which has the focus, and the filled danger Abort. What it says and when it closes without aborting anything is decided in
// `abort-question.ts`; the core aborts. This draws the dialog and answers whether the user confirmed.

import { abortQuestionHolds, abortQuestionTitle, lostByAborting } from "./abort-question";
import type { OperationInProgress, Repository } from "./core";
import type { Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { operationNoun } from "./operation-banner-text";
import { t } from "./strings";

/** What the question returns when the user confirms it. */
const CONFIRMED = "abort";

export interface AbortOperationDialog {
  /**
   * Asks whether to abort `operation`, half done in `repository`, which the title names as `named` where the Project holds several
   * (null where it holds one), and answers true once the user confirmed. Cancel, Escape, the dialog closing and the operation
   * ending meanwhile answer false. Asking while a question is open answers it false first.
   */
  ask(repository: Repository, operation: OperationInProgress, named: string | null): Promise<boolean>;
  /** `repository` has `operation` half done now, or none: a question about an operation that ended closes, aborting nothing. */
  follow(repository: Repository, operation: OperationInProgress | null): void;
  /** Closes the question, answering false. */
  close(): void;
}

export function createAbortOperationDialog(element: Elements): AbortOperationDialog {
  const view = element<HTMLDialogElement>("abort-operation-dialog");
  const title = element<HTMLElement>("abort-operation-title");
  const explanation = element<HTMLElement>("abort-operation-explanation");
  const abortButton = element<HTMLButtonElement>("abort-operation-abort");
  const cancelButton = element<HTMLButtonElement>("abort-operation-cancel");

  /** The question open, with the operation it is about and what answers it. */
  let asking: { repository: Repository; operation: OperationInProgress; answer: (confirmed: boolean) => void } | null = null;

  abortButton.textContent = t("abortQuestionAbort");
  cancelButton.textContent = t("abortQuestionCancel");
  // Escape does what Cancel does, as the dialog's safest action.
  const modal = modalDialog(view, (returnValue) => {
    const answered = asking;
    asking = null;
    answered?.answer(returnValue === CONFIRMED);
  });
  // A question rather than a form, as its action is a danger one: Enter confirms nothing, and only Abort does.
  abortButton.addEventListener("click", () => modal.close(CONFIRMED));
  cancelButton.addEventListener("click", () => modal.close());

  function ask(repository: Repository, operation: OperationInProgress, named: string | null): Promise<boolean> {
    close();
    return new Promise((answer) => {
      asking = { repository, operation, answer };
      // Escape leaves the return value as it was, so an earlier confirmation must not answer this one.
      view.returnValue = "";
      title.textContent = t(abortQuestionTitle(named), {
        operation: t(operationNoun(operation.kind)),
        ...(named === null ? {} : { repository: named }),
      });
      title.title = repository.root;
      explanation.textContent = t(lostByAborting(operation.kind));
      modal.open(cancelButton);
    });
  }

  function follow(repository: Repository, operation: OperationInProgress | null): void {
    if (asking !== null && asking.repository.root === repository.root && !abortQuestionHolds(asking.operation.kind, operation)) {
      close();
    }
  }

  function close(): void {
    modal.close();
    // Closed with no event, as when it was not open: nothing was aborted.
    const answered = asking;
    asking = null;
    answered?.answer(false);
  }

  return { ask, follow, close };
}
