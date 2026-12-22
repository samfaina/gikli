// The rejected push dialog: the upstream of the current branch rejected its push, as it has commits the branch lacks,
// and the user chooses to merge or rebase them before the push runs again, and whether to do so silently from then on.
// The core integrates, pushes again and remembers the choice; this draws the dialog.

import { updateAndPush, type PushTags, type PushTarget, type Repository, type UpdateMethod } from "./core";
import type { ClosingTab } from "./tab-lifecycle";
import { folderName, setWaiting, type Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { offeredAction } from "./offered-action";
import { t } from "./strings";

/** What the rejected push dialog needs from the window around it. */
export interface RejectedPushDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The update or the push moved the branches of `repository`, even when it failed. */
  branchesMoved(repository: Repository): void;
}

export interface RejectedPushDialog {
  /**
   * Offers to integrate `target`, the upstream that rejected the push of the current branch of `repository`, and push
   * there again with `tags`. `pushed` runs once the push went through. While the merge or rebase of another push runs, the
   * dialog stays with that one: where this push was asked for says that it was rejected.
   */
  open(repository: Repository, target: PushTarget, tags: PushTags, pushed?: () => void): void;
  /** Closes the dialog. */
  close(): void;
}

export function createRejectedPushDialog(element: Elements, host: RejectedPushDialogHost): RejectedPushDialog {
  const view = element<HTMLDialogElement>("rejected-push-dialog");
  const title = element<HTMLElement>("rejected-push-title");
  const explanation = element<HTMLElement>("rejected-push-explanation");
  const rememberCheck = element<HTMLInputElement>("rejected-push-remember");
  const mergeButton = element<HTMLButtonElement>("rejected-push-merge");
  const rebaseButton = element<HTMLButtonElement>("rejected-push-rebase");
  const cancelButton = element<HTMLButtonElement>("rejected-push-cancel");
  const message = element<HTMLElement>("rejected-push-message");

  /** The push the dialog offers to run again, while it is open, and whether its merge or rebase runs. */
  const rejected = offeredAction<{ repository: Repository; target: PushTarget; tags: PushTags; pushed?: () => void }>();

  element<HTMLElement>("rejected-push-remember-label").textContent = t("rejectedPushRemember");
  mergeButton.textContent = t("rejectedPushMerge");
  rebaseButton.textContent = t("rejectedPushRebase");
  cancelButton.textContent = t("rejectedPushCancel");

  // Escape does what Cancel does, nothing while the action runs.
  const modal = modalDialog(view, () => rejected.withdraw(), close);
  cancelButton.addEventListener("click", close);
  mergeButton.addEventListener("click", () => void update("merge"));
  rebaseButton.addEventListener("click", () => void update("rebase"));

  function open(repository: Repository, target: PushTarget, tags: PushTags, pushed?: () => void): void {
    if (!rejected.offer({ repository, target, tags, pushed })) {
      return;
    }
    title.textContent = t("rejectedPushTitle", { target: label(target) });
    title.title = repository.root;
    explanation.textContent = t("rejectedPushExplanation", {
      remote: target.remote,
      branch: target.branch,
      name: folderName(repository.root),
    });
    rememberCheck.checked = false;
    message.textContent = "";
    allowChoice(true);
    modal.open(mergeButton);
  }

  function close(): void {
    if (rejected.running()) {
      return;
    }
    modal.close();
  }

  function allowChoice(allowed: boolean): void {
    mergeButton.disabled = !allowed;
    rebaseButton.disabled = !allowed;
    rememberCheck.disabled = !allowed;
    setWaiting(cancelButton, !allowed);
  }

  async function update(method: UpdateMethod): Promise<void> {
    const shown = rejected.start();
    if (shown === null) {
      return;
    }
    allowChoice(false);
    // What runs shows in the line the dialog keeps for the operation.
    message.replaceChildren();
    let failure: { error: unknown } | null = null;
    try {
      // An update that stops on a conflict opens the conflicts dialog, and pushes nothing.
      await updateAndPush(shown.repository, shown.target, shown.tags, method, rememberCheck.checked);
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it updates until the tab stays or closes.
    host.whenOpen(
      () => {
        rejected.end();
        host.branchesMoved(shown.repository);
        if (failure === null) {
          close();
          shown.pushed?.();
        } else {
          message.replaceChildren(host.errorView(failure.error));
          allowChoice(true);
        }
      },
      () => {
        // Its tab closed: nothing is read again, opened or shown for it.
        rejected.end();
        close();
      },
    );
  }

  return { open, close };
}

/** How the dialog names `target`, as `remote/branch`. */
function label(target: PushTarget): string {
  return `${target.remote}/${target.branch}`;
}
