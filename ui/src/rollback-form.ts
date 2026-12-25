// The form that lists what a rollback would discard, and discards it once the user confirms.

import { isFailure, rollbackFiles, rollbackPlan, stagingRollbackPlan, type Change, type RollbackPlan, type Repository, type StagingSide } from "./core";
import { plainFact } from "./empty-state";
import { createModalDialog, modalActions, modalCheck } from "./modal-dialog";
import { t } from "./strings";
import type { ClosingTab } from "./tab-lifecycle";

/** What the form needs from the view of the Repository around it. */
export interface RollbackFormHost extends ClosingTab {
  repository: Repository;
  /** What to say about a change besides its path. */
  describeChange(change: Change): string;
  /** The rollback ran, so the changes need reading again. */
  rolledBack(): void;
  /** What to say about an error from the core. */
  describeError(error: unknown): string;
}

/**
 * A form that confirms a rollback, in a modal dialog that opens when something opens the form. Only its button runs the
 * rollback: it is no submit button, so that Enter in the form cannot, and the focus starts on Cancel. Once it closes, the focus
 * goes back where it was, or to what `returnTo` finds when that is gone.
 */
export function createRollbackForm(host: RollbackFormHost): {
  view: HTMLDialogElement;
  open: (paths: string[], side?: StagingSide | null, returnTo?: () => HTMLElement | null) => void;
} {
  const { repository } = host;
  const card = document.createElement("div");
  card.className = "modal-form";
  const title = document.createElement("h2");
  title.textContent = t("rollbackTitle");
  const explanation = document.createElement("p");
  explanation.textContent = t("rollbackExplanation");
  const files = document.createElement("ul");
  files.className = "modal-list modal-list-scroll";

  const deleteAdded = document.createElement("input");
  deleteAdded.type = "checkbox";
  deleteAdded.dataset.testid = "rollback-delete-added";
  const deleteAddedLabel = modalCheck(deleteAdded, t("rollbackDeleteAdded"));

  const message = document.createElement("div");
  message.className = "modal-message";
  message.dataset.testid = "rollback-message";
  // Notes and errors alike are read out when they show.
  message.setAttribute("role", "alert");
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "button-danger button-primary";
  confirm.dataset.testid = "rollback-confirm";
  confirm.textContent = t("rollbackConfirm");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.dataset.testid = "rollback-cancel";
  cancel.textContent = t("changelistFormCancel");
  card.append(title, explanation, files, deleteAddedLabel, message, modalActions(cancel, confirm));

  /** What the user is confirming, once the core has said. */
  let plan: RollbackPlan | null = null;
  /** The paths the user selected, which the list is about. */
  let selection: string[] = [];
  /** The side of the index the selection is on in Staging mode. */
  let selectionSide: StagingSide | null = null;
  /** Counts the times the list was asked for, so a late answer about an earlier selection is dropped. */
  let requests = 0;

  /** Says `said`, which is an error message when `failed`. */
  const say = (said: string | HTMLElement, failed: boolean): void => {
    message.className = failed ? "message-error" : "modal-message";
    message.replaceChildren(said);
  };

  const show = (shown: RollbackPlan | null, said: string | HTMLElement, failed = false): void => {
    plan = shown;
    files.replaceChildren(
      ...(shown?.files ?? []).map((change) => {
        const item = document.createElement("li");
        item.dataset.testid = "rollback-file";
        item.dataset.path = change.path;
        item.textContent = t("rollbackFile", { path: change.path, description: host.describeChange(change) });
        return item;
      }),
    );
    deleteAddedLabel.hidden = !(shown?.hasAddedFiles ?? false);
    deleteAdded.checked = false;
    say(said, failed);
    confirm.hidden = shown === null || shown.files.length === 0;
  };

  /** Shows what a rollback of the selection would discard now, with `note` when there is something to say. */
  const load = async (note: string): Promise<void> => {
    requests += 1;
    const thisRequest = requests;
    try {
      const found = await (selectionSide === null ? rollbackPlan(repository, selection) : stagingRollbackPlan(repository, selection, selectionSide));
      if (thisRequest === requests) {
        show(found, found.files.length === 0 ? plainFact("rollbackNothing") : note);
      }
    } catch (error) {
      if (thisRequest === requests) {
        show(null, host.describeError(error), true);
      }
    }
  };

  const modal = createModalDialog("rollback-form", card, {
    title,
    description: explanation,
    closed: () => {
      requests += 1;
      plan = null;
    },
  });
  cancel.addEventListener("click", () => modal.close());
  confirm.addEventListener("click", async () => {
    if (plan === null) {
      return;
    }
    // The form can close while the rollback runs, and open again for other changes: what comes back is only for this opening.
    const thisRequest = requests;
    confirm.disabled = true;
    say("", false);
    let failure: { error: unknown } | null = null;
    try {
      await rollbackFiles(repository, plan, deleteAdded.checked);
    } catch (error) {
      failure = { error };
    }
    const allow = (): void => {
      confirm.disabled = false;
    };
    host.whenOpen(() => {
      if (failure === null) {
        allow();
        if (requests === thisRequest) {
          modal.close();
        }
        host.rolledBack();
        return;
      }
      const { error } = failure;
      if (requests !== thisRequest) {
        allow();
      } else if (isFailure(error) && error.kind === "rollbackListOutdated") {
        void load(host.describeError(error)).finally(allow);
      } else {
        say(host.describeError(error), true);
        allow();
      }
    }, allow);
  });

  return {
    view: modal.dialog,
    open: (paths, side = null, returnTo) => {
      selection = paths;
      selectionSide = side;
      show(null, "");
      modal.open(cancel, returnTo);
      void load("");
    },
  };
}
