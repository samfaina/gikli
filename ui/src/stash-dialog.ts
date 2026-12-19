// The stash dialog: the Repository to stash in, with the branch HEAD is on, a message, and whether
// the stash keeps the index and includes the files git does not track. The core stashes and says
// when there is nothing to stash or the Repository cannot stash; this only draws the dialog.

import { currentBranch, stash, stashes, type Repository, type StashUnavailable } from "./core";
import { dialogOpenings, type ClosingTab } from "./tab-lifecycle";
import { type Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { pathInProject } from "./operations-view";
import { SHORT_HASH_LENGTH } from "./log-details";
import { makeSelect } from "./select";
import { t, type StringKey } from "./strings";

/** What the stash dialog needs from the window around it. */
export interface StashDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The changes of `repository` went into a stash. */
  stashed(repository: Repository): void;
}

export interface StashDialog {
  /**
   * Opens the dialog on `repository`, one of the `repositories` of the Project at `folder` the user can choose from, each named
   * by its path in that folder.
   */
  open(repository: Repository, repositories: Repository[], folder: string): void;
  /** Closes the dialog. */
  close(): void;
}

/** What the user reads when a Repository cannot stash. */
export const STASH_UNAVAILABLE_LABELS: Record<StashUnavailable, StringKey> = {
  noCommits: "stashUnavailableNoCommits",
};

export function createStashDialog(element: Elements, host: StashDialogHost): StashDialog {
  const view = element<HTMLDialogElement>("stash-dialog");
  const title = element<HTMLElement>("stash-dialog-title");
  const repositorySelect = makeSelect(element<HTMLButtonElement>("stash-dialog-repository"));
  const branch = element<HTMLElement>("stash-dialog-branch");
  const messageInput = element<HTMLInputElement>("stash-dialog-message");
  const keepIndexInput = element<HTMLInputElement>("stash-dialog-keep-index");
  const includeUntrackedInput = element<HTMLInputElement>("stash-dialog-include-untracked");
  const stashButton = element<HTMLButtonElement>("stash-dialog-stash");
  const cancelButton = element<HTMLButtonElement>("stash-dialog-cancel");
  const status = element<HTMLElement>("stash-dialog-status");

  let repositories: Repository[] = [];
  /** Tells the answers about the Repository chosen now from those about one chosen before, here or in an earlier opening. */
  const openings = dialogOpenings();
  /** Whether the Repository chosen can stash, as far as its reads tell. */
  let allowed = false;

  title.textContent = t("stashDialogTitle");
  element<HTMLElement>("stash-dialog-repository-label").textContent = t("stashDialogRepository");
  element<HTMLElement>("stash-dialog-message-label").textContent = t("stashDialogMessage");
  element<HTMLElement>("stash-dialog-keep-index-label").textContent = t("stashDialogKeepIndex");
  element<HTMLElement>("stash-dialog-include-untracked-label").textContent = t("stashDialogIncludeUntracked");
  stashButton.textContent = t("stashDialogStash");
  cancelButton.textContent = t("stashDialogCancel");
  const modal = modalDialog(view, () => openings.renew());
  view.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    void stashChanges();
  });
  cancelButton.addEventListener("click", close);
  repositorySelect.addEventListener("change", () => void showChosen());

  function open(repository: Repository, ofProject: Repository[], folder: string): void {
    repositories = ofProject.some((other) => other.root === repository.root) ? ofProject : [repository, ...ofProject];
    repositorySelect.offer(repositories.map((other, index) => ({ value: String(index), label: pathInProject(folder, other.root), path: true })));
    repositorySelect.value = String(repositories.findIndex((other) => other.root === repository.root));
    messageInput.value = "";
    keepIndexInput.checked = false;
    includeUntrackedInput.checked = false;
    modal.open(cancelButton);
    void showChosen();
  }

  function close(): void {
    modal.close();
  }

  function chosen(): Repository | null {
    return repositories[Number(repositorySelect.value)] ?? null;
  }

  /** Enables Stash while the Repository chosen can stash and no stash runs, one of an earlier opening included. */
  function allowStash(): void {
    stashButton.disabled = !allowed || openings.running();
  }

  /** Shows the branch HEAD of the chosen Repository is on, and whether it can stash at all. */
  async function showChosen(): Promise<void> {
    const repository = chosen();
    openings.renew();
    const stillChosen = openings.current();
    status.replaceChildren();
    branch.textContent = "";
    allowed = false;
    allowStash();
    if (repository === null) {
      return;
    }
    const [head, listed] = await Promise.allSettled([currentBranch(repository), stashes(repository)]);
    if (!stillChosen()) {
      return;
    }
    if (head.status === "fulfilled") {
      branch.textContent =
        head.value.kind === "branch"
          ? t("stashDialogBranch", { branch: head.value.name })
          : t("stashDialogDetached", { hash: head.value.hash.slice(0, SHORT_HASH_LENGTH) });
    }
    if (listed.status === "rejected") {
      status.replaceChildren(host.errorView(listed.reason));
    } else if (listed.value.unavailable !== null) {
      status.textContent = t(STASH_UNAVAILABLE_LABELS[listed.value.unavailable]);
      return;
    }
    allowed = true;
    allowStash();
  }

  async function stashChanges(): Promise<void> {
    const repository = chosen();
    if (repository === null || stashButton.disabled) {
      return;
    }
    const action = openings.start();
    allowStash();
    status.textContent = t("stashDialogStashing");
    let failure: { error: unknown } | null = null;
    try {
      await stash(repository, {
        message: messageInput.value,
        keepIndex: keepIndexInput.checked,
        includeUntracked: includeUntrackedInput.checked,
      });
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it stashes until the tab stays or closes.
    host.whenOpen(
      () => {
        action.end();
        allowStash();
        if (failure === null) {
          host.stashed(repository);
        }
        if (!action.inDialog()) {
          return;
        }
        if (failure === null) {
          close();
        } else {
          status.replaceChildren(host.errorView(failure.error));
          messageInput.focus();
        }
      },
      () => action.end(),
    );
  }

  return { open, close };
}
