// The commits the deleted branches took away, as their notification shows them: those that HEAD did not have when the branches
// went, under the branch each was of. The core finds them; this only lists them.

import type { ListedCommit, UnmergedBranch } from "./core";
import { type Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { fillCommitRow } from "./listed-commit";
import { t } from "./strings";

export interface UnmergedCommitsView {
  /** Shows the commits each of `branches`, deleted, took away, newest first. */
  open(branches: UnmergedBranch[]): void;
  /** Closes the view. */
  close(): void;
}

export function createUnmergedCommitsView(element: Elements): UnmergedCommitsView {
  const view = element<HTMLDialogElement>("unmerged-commits");
  const title = element<HTMLElement>("unmerged-commits-title");
  const list = element<HTMLElement>("unmerged-commits-list");
  const closeButton = element<HTMLButtonElement>("unmerged-commits-close");

  closeButton.textContent = t("unmergedCommitsClose");
  const modal = modalDialog(view);
  closeButton.addEventListener("click", close);

  function open(branches: UnmergedBranch[]): void {
    const [only] = branches;
    title.textContent =
      branches.length === 1 ? t("unmergedCommitsTitle", { branch: only!.branch }) : t("unmergedCommitsTitleMany");
    list.replaceChildren(
      ...branches.flatMap(({ branch, commits }) => {
        const rows = document.createElement("ul");
        rows.append(...commits.map(row));
        if (branches.length === 1) {
          return [rows];
        }
        const name = document.createElement("h3");
        name.className = "unmerged-commits-branch";
        name.dataset.testid = "unmerged-commits-branch";
        name.textContent = branch;
        return [name, rows];
      }),
    );
    list.scrollTop = 0;
    modal.open(closeButton);
  }

  function row(commit: ListedCommit): HTMLElement {
    const item = document.createElement("li");
    item.className = "push-commit";
    item.dataset.testid = "unmerged-commit";
    item.dataset.hash = commit.hash;
    fillCommitRow(item, commit);
    return item;
  }

  function close(): void {
    modal.close();
  }

  return { open, close };
}
