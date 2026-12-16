// The rename dialog: a new name for a local branch, and whether it lets go of its upstream. The core
// cleans the name as it is typed, and checks and renames the branch; this only draws the dialog.

import { cleanBranchName, isFailure, localBranches, renameBranch, type Repository } from "./core";
import type { ClosingTab } from "./tab-lifecycle";
import { folderName, type Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { cleanAsTyped } from "./new-branch-dialog";
import { t } from "./strings";

/** What the rename dialog needs from the window around it. */
export interface RenameBranchDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** A branch of `repository` was renamed, maybe the one HEAD is on. */
  branchesMoved(repository: Repository): void;
}

export interface RenameBranchDialog {
  /** Opens the dialog on the local branch `name` of `repository`. */
  open(repository: Repository, name: string): void;
  /** Closes the dialog. */
  close(): void;
}

export function createRenameBranchDialog(element: Elements, host: RenameBranchDialogHost): RenameBranchDialog {
  const view = element<HTMLDialogElement>("rename-branch");
  const title = element<HTMLElement>("rename-branch-title");
  const nameInput = element<HTMLInputElement>("rename-branch-name");
  const unsetOption = element<HTMLElement>("rename-branch-unset-upstream-option");
  const unsetInput = element<HTMLInputElement>("rename-branch-unset-upstream");
  const unsetLabel = element<HTMLElement>("rename-branch-unset-upstream-label");
  const message = element<HTMLElement>("rename-branch-message");
  const renameButton = element<HTMLButtonElement>("rename-branch-rename");
  const cancelButton = element<HTMLButtonElement>("rename-branch-cancel");

  let shown: { repository: Repository; name: string } | null = null;

  element<HTMLElement>("rename-branch-name-label").textContent = t("renameBranchName");
  renameButton.textContent = t("renameBranchRename");
  cancelButton.textContent = t("renameBranchCancel");
  const modal = modalDialog(view, () => {
    shown = null;
  });
  view.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    void rename();
  });
  cancelButton.addEventListener("click", close);
  nameInput.addEventListener("input", () => void cleanAsTyped(nameInput));

  function open(repository: Repository, name: string): void {
    const current = { repository, name };
    shown = current;
    title.textContent = t("renameBranchTitle", { branch: name, name: folderName(repository.root) });
    title.title = repository.root;
    nameInput.value = name;
    unsetInput.checked = false;
    unsetOption.hidden = true;
    message.replaceChildren();
    renameButton.disabled = false;
    modal.open(cancelButton);
    void showUpstream(current);
  }

  /** Offers to unset the upstream only when the branch has one. */
  async function showUpstream(current: { repository: Repository; name: string }): Promise<void> {
    let upstream: string | null = null;
    try {
      upstream = (await localBranches(current.repository)).find((branch) => branch.name === current.name)?.upstream?.name ?? null;
    } catch {
      // Without the upstream the option stays hidden, and the rename keeps it.
    }
    if (shown !== current || upstream === null) {
      return;
    }
    unsetLabel.textContent = t("renameBranchUnsetUpstream", { upstream });
    unsetOption.hidden = false;
  }

  function close(): void {
    modal.close();
  }

  async function rename(): Promise<void> {
    const current = shown;
    if (current === null || renameButton.disabled) {
      return;
    }
    renameButton.disabled = true;
    message.textContent = t("renameBranchRenaming");
    let failure: { error: unknown } | null = null;
    try {
      // Cleaned here too, as a name pasted and renamed at once may not have been yet.
      const newName = await cleanBranchName(nameInput.value);
      if (shown === current) {
        nameInput.value = newName;
      }
      await renameBranch(current.repository, current.name, newName, !unsetOption.hidden && unsetInput.checked);
    } catch (error) {
      failure = { error };
      // The branch may have taken its new name before its upstream could not be unset: the dialog goes on with that one.
      if (isFailure(error) && error.kind === "upstreamNotUnset") {
        current.name = error.name;
      }
    }
    // While its tab is closing, the dialog goes on saying that it renames until the tab stays or closes.
    host.whenOpen(() => {
      host.branchesMoved(current.repository);
      if (shown !== current) {
        return;
      }
      if (failure === null) {
        close();
      } else {
        message.replaceChildren(host.errorView(failure.error));
        renameButton.disabled = false;
        nameInput.focus();
      }
    });
  }

  return { open, close };
}
