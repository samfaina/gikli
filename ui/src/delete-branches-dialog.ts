// The delete dialog: the local branches to delete, one or several, merged or not. The current branch
// is not on offer, as git keeps it. The core deletes them and raises the notification that can bring
// them back; this only draws the dialog.

import { currentBranch, deleteBranches, localBranches, type CurrentBranch, type Repository } from "./core";
import type { ClosingTab } from "./tab-lifecycle";
import { folderName, type Elements } from "./dom";
import { emptyState } from "./empty-state";
import { deleteBranchesEmpty } from "./empty-states";
import { modalDialog } from "./modal-dialog";
import { t } from "./strings";

/** What the delete dialog needs from the window around it. */
export interface DeleteBranchesDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The folder of the Project shown, which the notification of the deletion is about, or null once its tab closed. */
  project(): string | null;
  /** Branches of `repository` were deleted. */
  branchesMoved(repository: Repository): void;
}

export interface DeleteBranchesDialog {
  /** Opens the dialog on the local branches of `repository`, with `ticked` ticked when it is one of them. */
  open(repository: Repository, ticked: string | null): void;
  /** Closes the dialog. */
  close(): void;
}

export function createDeleteBranchesDialog(element: Elements, host: DeleteBranchesDialogHost): DeleteBranchesDialog {
  const view = element<HTMLDialogElement>("delete-branches");
  const title = element<HTMLElement>("delete-branches-title");
  const list = element<HTMLUListElement>("delete-branches-list");
  const message = element<HTMLElement>("delete-branches-message");
  const deleteButton = element<HTMLButtonElement>("delete-branches-delete");
  const cancelButton = element<HTMLButtonElement>("delete-branches-cancel");

  let shown: { repository: Repository } | null = null;

  deleteButton.textContent = t("deleteBranchesDelete");
  cancelButton.textContent = t("deleteBranchesCancel");
  const modal = modalDialog(view, () => {
    shown = null;
  });
  // A question rather than a form, as its action is a danger one: Enter on a branch deletes nothing, and only Delete does.
  deleteButton.addEventListener("click", () => void remove());
  cancelButton.addEventListener("click", close);
  list.addEventListener("change", showTicked);

  function open(repository: Repository, ticked: string | null): void {
    const current = { repository };
    shown = current;
    title.textContent = t("deleteBranchesTitle", { name: folderName(repository.root) });
    title.title = repository.root;
    list.replaceChildren();
    message.replaceChildren();
    deleteButton.disabled = true;
    modal.open(cancelButton);
    void listBranches(current, ticked);
  }

  /** Lists the local branches other than the current one, each with a box to tick. */
  async function listBranches(current: { repository: Repository }, ticked: string | null): Promise<void> {
    let names: string[];
    let head: CurrentBranch;
    try {
      const [branches, read] = await Promise.all([localBranches(current.repository), currentBranch(current.repository)]);
      head = read;
      const onBranch = head.kind === "branch" ? head.name : null;
      names = branches.map((branch) => branch.name).filter((name) => name !== onBranch);
    } catch (error) {
      if (shown === current) {
        message.replaceChildren(host.errorView(error));
      }
      return;
    }
    if (shown !== current) {
      return;
    }
    if (names.length === 0) {
      message.replaceChildren(emptyState(deleteBranchesEmpty(head), "compact"));
    }
    list.replaceChildren(
      ...names.map((name) => {
        const item = document.createElement("li");
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.value = name;
        box.checked = name === ticked;
        box.dataset.testid = "delete-branches-branch";
        box.dataset.name = name;
        const text = document.createElement("span");
        text.textContent = name;
        label.append(box, text);
        item.append(label);
        return item;
      }),
    );
    showTicked();
  }

  /** The names of the branches ticked, in the order listed. */
  function tickedNames(): string[] {
    return [...list.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].filter((box) => box.checked).map((box) => box.value);
  }

  function showTicked(): void {
    deleteButton.disabled = tickedNames().length === 0;
  }

  function close(): void {
    modal.close();
  }

  async function remove(): Promise<void> {
    const current = shown;
    const project = host.project();
    const names = tickedNames();
    if (current === null || project === null || names.length === 0 || deleteButton.disabled) {
      return;
    }
    deleteButton.disabled = true;
    message.textContent = t("deleteBranchesDeleting");
    let failure: { error: unknown } | null = null;
    try {
      await deleteBranches(project, current.repository, names);
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it deletes until the tab stays or closes.
    host.whenOpen(() => {
      // Some branches may have gone before one git could not delete.
      host.branchesMoved(current.repository);
      if (shown !== current) {
        return;
      }
      if (failure === null) {
        close();
      } else {
        message.replaceChildren(host.errorView(failure.error));
        void listBranches(current, null);
      }
    });
  }

  return { open, close };
}
