// The unstash dialog: the stash to bring back, a warning when tracked files have uncommitted
// changes, whether to restore what was staged, and a name for a new branch. Apply keeps the stash,
// Pop drops it once it applied, and Branch creates the branch from it. The core does all of it and
// keeps a stash that conflicts; this only draws the dialog.

import { applyStash, cleanBranchName, stashBranch, unstashPlan, type Repository, type Stash, type Unstashed } from "./core";
import type { ClosingTab } from "./tab-lifecycle";
import { type Elements } from "./dom";
import { messageInPlace } from "./message-in-place";
import { modalDialog } from "./modal-dialog";
import { cleanAsTyped } from "./new-branch-dialog";
import { t } from "./strings";

/** What the unstash dialog needs from the window around it. */
export interface UnstashDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The folder of the Project the window shows, or null when it shows none, as once its tab closed. */
  project(): string | null;
  /** The stash came back into `repository`, which may now have files in conflict or be on a new branch. */
  unstashed(repository: Repository): void;
}

export interface UnstashDialog {
  /** Opens the dialog on `stash` of `repository`. */
  open(repository: Repository, stash: Stash, returnTo?: () => HTMLElement | null): void;
  /** Closes the dialog. */
  close(): void;
}

export function createUnstashDialog(element: Elements, host: UnstashDialogHost): UnstashDialog {
  const view = element<HTMLDialogElement>("unstash-dialog");
  const title = element<HTMLElement>("unstash-dialog-title");
  const stashLine = element<HTMLElement>("unstash-dialog-stash");
  const warning = element<HTMLElement>("unstash-dialog-warning");
  const restoreIndexInput = element<HTMLInputElement>("unstash-dialog-restore-index");
  const branchInput = element<HTMLInputElement>("unstash-dialog-branch");
  const applyButton = element<HTMLButtonElement>("unstash-dialog-apply");
  const popButton = element<HTMLButtonElement>("unstash-dialog-pop");
  const branchButton = element<HTMLButtonElement>("unstash-dialog-create-branch");
  const cancelButton = element<HTMLButtonElement>("unstash-dialog-cancel");
  const status = element<HTMLElement>("unstash-dialog-status");

  let shown: { repository: Repository; stash: Stash } | null = null;
  /** Tells the answer about the stash opened last from one about a stash opened before. */
  let latestOpen = 0;
  let busy = false;

  title.textContent = t("unstashDialogTitle");
  element<HTMLElement>("unstash-dialog-restore-index-label").textContent = t("unstashDialogRestoreIndex");
  element<HTMLElement>("unstash-dialog-branch-label").textContent = t("unstashDialogBranch");
  applyButton.textContent = t("unstashDialogApply");
  popButton.textContent = t("unstashDialogPop");
  branchButton.textContent = t("unstashDialogCreateBranch");
  cancelButton.textContent = t("unstashDialogCancel");
  applyButton.addEventListener("click", () => void unstash(false));
  popButton.addEventListener("click", () => void unstash(true));
  branchButton.addEventListener("click", () => void branch());
  const modal = modalDialog(view, () => {
    latestOpen += 1;
    shown = null;
  });
  cancelButton.addEventListener("click", close);
  branchInput.addEventListener("input", () => {
    enable();
    void cleanAsTyped(branchInput);
  });
  branchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void branch();
    }
  });

  function open(repository: Repository, stash: Stash, returnTo?: () => HTMLElement | null): void {
    shown = { repository, stash };
    const thisOpen = ++latestOpen;
    stashLine.textContent = t("unstashDialogStash", { name: stash.name, message: stash.message });
    warning.replaceChildren();
    warning.hidden = true;
    status.replaceChildren();
    restoreIndexInput.checked = false;
    branchInput.value = "";
    enable();
    modal.open(popButton, returnTo);
    void unstashPlan(repository, stash.hash).then(
      (plan) => {
        if (thisOpen !== latestOpen) {
          return;
        }
        const warnings = [];
        if (plan.localChanges) {
          warnings.push(t("unstashDialogLocalChanges"));
        }
        if (plan.untrackedInTheWay.length > 0) {
          warnings.push(t("unstashDialogUntrackedInTheWay", { files: plan.untrackedInTheWay.join(", ") }));
        }
        if (warnings.length > 0) {
          warning.replaceChildren(messageInPlace("warning", warnings.join(" ")));
        }
        warning.hidden = warnings.length === 0;
      },
      (error: unknown) => {
        if (thisOpen === latestOpen) {
          status.replaceChildren(host.errorView(error));
        }
      },
    );
  }

  function close(): void {
    modal.close();
  }

  function enable(): void {
    applyButton.disabled = busy;
    popButton.disabled = busy;
    branchButton.disabled = busy || branchInput.value.trim() === "";
  }

  async function unstash(pop: boolean): Promise<void> {
    await run((project, repository, stash) =>
      applyStash(project, repository, stash.hash, { pop, restoreIndex: restoreIndexInput.checked }),
    );
  }

  async function branch(): Promise<void> {
    if (branchButton.disabled) {
      return;
    }
    const name = await cleanBranchName(branchInput.value);
    await run((project, repository, stash) => stashBranch(project, repository, stash.hash, name));
  }

  /** Runs `change` on the stash shown, and closes the dialog once it came back, conflicts or not. */
  async function run(change: (project: string, repository: Repository, stash: Stash) => Promise<Unstashed>): Promise<void> {
    const project = host.project();
    const current = shown;
    if (project === null || current === null || busy) {
      return;
    }
    const thisOpen = latestOpen;
    busy = true;
    enable();
    // What runs shows in the line the dialog keeps for the operation.
    status.replaceChildren();
    let failure: { error: unknown } | null = null;
    try {
      await change(project, current.repository, current.stash);
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it unstashes until the tab stays or closes.
    host.whenOpen(
      () => {
        busy = false;
        enable();
        host.unstashed(current.repository);
        if (thisOpen !== latestOpen) {
          return;
        }
        if (failure === null) {
          close();
        } else {
          status.replaceChildren(host.errorView(failure.error));
        }
      },
      () => {
        busy = false;
      },
    );
  }

  return { open, close };
}
