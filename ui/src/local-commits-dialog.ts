// The local commits dialog: checking out a remote branch would move the local branch of its name to it and lose commits of that
// branch, and the user chooses to drop them, with a Backup to undo it, or to rebase them onto the remote branch. The core checks out,
// saves the Backup and rebases; this draws the dialog.

import type { BlockedCheckout } from "./blocked-checkout-dialog";
import { checkOutRemoteBranch, checkoutBlocked, localCommitsWouldBeLost, type CheckoutTarget, type LocalCommits, type Repository } from "./core";
import type { ClosingTab } from "./tab-lifecycle";
import { folderName, setWaiting, type Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { t } from "./strings";

/** The local commits a checkout of a remote branch would lose, as the core tells them. */
export type LostLocalCommits = NonNullable<ReturnType<typeof localCommitsWouldBeLost>>;

/** What the local commits dialog needs from the window around it. */
export interface LocalCommitsDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The folder of the Project the window shows, or null when it shows none, as once its tab closed. */
  project(): string | null;
  /** HEAD of `repository` may have moved, and its branches changed, even when the checkout failed. */
  headMoved(repository: Repository): void;
  /** Files block the checkout of `target` in `repository`, as `blocked` lists them, for the user to choose how to go on. */
  checkoutBlocked(repository: Repository, target: CheckoutTarget, blocked: BlockedCheckout): void;
}

export interface LocalCommitsDialog {
  /** Opens the dialog on `lost`, the local commits of `repository` a checkout of a remote branch would lose. */
  open(repository: Repository, lost: LostLocalCommits): void;
  /** Closes the dialog. */
  close(): void;
}

export function createLocalCommitsDialog(element: Elements, host: LocalCommitsDialogHost): LocalCommitsDialog {
  const view = element<HTMLDialogElement>("local-commits-dialog");
  const title = element<HTMLElement>("local-commits-title");
  const explanation = element<HTMLElement>("local-commits-explanation");
  const dropButton = element<HTMLButtonElement>("local-commits-drop");
  const rebaseButton = element<HTMLButtonElement>("local-commits-rebase");
  const cancelButton = element<HTMLButtonElement>("local-commits-cancel");
  const message = element<HTMLElement>("local-commits-message");

  /** The checkout the dialog offers to go on with, while it is open. */
  let shown: { repository: Repository; lost: LostLocalCommits } | null = null;
  let busy = false;

  dropButton.textContent = t("localCommitsDrop");
  cancelButton.textContent = t("localCommitsCancel");
  dropButton.addEventListener("click", () => void checkOut("drop"));
  rebaseButton.addEventListener("click", () => void checkOut("rebase"));
  // Escape does what Cancel does, nothing while the action runs.
  const modal = modalDialog(
    view,
    () => {
      shown = null;
    },
    close,
  );
  cancelButton.addEventListener("click", close);

  function open(repository: Repository, lost: LostLocalCommits): void {
    shown = { repository, lost };
    title.textContent = t("localCommitsTitle", { remoteBranch: lost.remoteBranch });
    title.title = repository.root;
    rebaseButton.textContent = t("localCommitsRebase", { remoteBranch: lost.remoteBranch });
    explanation.textContent = t(lost.commits === 1 ? "localCommitsExplanationOne" : "localCommitsExplanation", {
      branch: lost.branch,
      remoteBranch: lost.remoteBranch,
      commits: String(lost.commits),
      name: folderName(repository.root),
    });
    message.replaceChildren();
    allowChoice(true);
    modal.open(rebaseButton);
  }

  function close(): void {
    if (busy) {
      return;
    }
    modal.close();
  }

  function allowChoice(allowed: boolean): void {
    dropButton.disabled = !allowed;
    rebaseButton.disabled = !allowed;
  }

  async function checkOut(localCommits: LocalCommits): Promise<void> {
    const current = shown;
    const project = host.project();
    if (current === null || project === null || busy) {
      return;
    }
    busy = true;
    allowChoice(false);
    const { remoteBranch } = current.lost;
    // What runs shows in the line the dialog keeps for the operation, and its own Cancel waits.
    message.replaceChildren();
    setWaiting(cancelButton, true);
    let failure: { error: unknown } | null = null;
    try {
      // A rebase that stops on a conflict opens the conflicts dialog, and is in progress.
      await checkOutRemoteBranch(project, current.repository, remoteBranch, localCommits);
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that the action runs until the tab stays or closes.
    host.whenOpen(
      () => {
        busy = false;
        setWaiting(cancelButton, false);
        host.headMoved(current.repository);
        const blocked = failure === null ? null : checkoutBlocked(failure.error);
        if (failure === null) {
          close();
        } else if (blocked !== null) {
          close();
          host.checkoutBlocked(current.repository, { kind: "remoteBranch", name: remoteBranch, localCommits }, blocked);
        } else {
          message.replaceChildren(host.errorView(failure.error));
          allowChoice(true);
        }
      },
      () => {
        // Its tab closed: nothing is read again, opened or shown for it.
        busy = false;
        setWaiting(cancelButton, false);
        close();
      },
    );
  }

  return { open, close };
}
