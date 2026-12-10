// The commits a deleted branch took away, as the link of its notification shows them: those that
// HEAD did not have when the branch went. The core finds them; this only lists them.

import type { ListedCommit } from "./core";
import { type Elements } from "./dom";
import { modalDialog } from "./modal-dialog";
import { fillCommitRow } from "./listed-commit";
import { t } from "./strings";

export interface UnmergedCommitsView {
  /** Shows `commits`, newest first, the ones the deleted branch `branch` took away. */
  open(branch: string, commits: ListedCommit[]): void;
  /** Closes the view. */
  close(): void;
}

export function createUnmergedCommitsView(element: Elements): UnmergedCommitsView {
  const view = element<HTMLDialogElement>("unmerged-commits");
  const title = element<HTMLElement>("unmerged-commits-title");
  const list = element<HTMLUListElement>("unmerged-commits-list");
  const closeButton = element<HTMLButtonElement>("unmerged-commits-close");

  closeButton.textContent = t("unmergedCommitsClose");
  const modal = modalDialog(view);
  closeButton.addEventListener("click", close);

  function open(branch: string, commits: ListedCommit[]): void {
    title.textContent = t("unmergedCommitsTitle", { branch });
    list.replaceChildren(
      ...commits.map((commit) => {
        const item = document.createElement("li");
        item.className = "push-commit";
        item.dataset.testid = "unmerged-commit";
        item.dataset.hash = commit.hash;
        fillCommitRow(item, commit);
        return item;
      }),
    );
    modal.open(closeButton);
  }

  function close(): void {
    modal.close();
  }

  return { open, close };
}
