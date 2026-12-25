// The pull dialog: the Repository and its current branch, the remote and branch to pull from, and how
// to integrate it. The core picks the source the dialog starts from, remembers another one the user
// pulls from, and pulls; this draws the dialog and keeps contradicting options from being ticked
// together.

import { pull, pullPlan, type PullOptions, type PullPlan, type Repository } from "./core";
import { dialogOpenings, type ClosingTab } from "./tab-lifecycle";
import { folderName, type Elements } from "./dom";
import { emptyState } from "./empty-state";
import { NO_REMOTE_TO_PULL } from "./empty-states";
import { modalDialog } from "./modal-dialog";
import { makeSelect } from "./select";
import { suggestValues } from "./suggestion-field";
import { t, type StringKey } from "./strings";

/** What the pull dialog needs from the window around it. */
export interface PullDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The folder of the Project in view, or null when there is none, as once its tab closed. */
  project(): string | null;
  /** The pull moved HEAD of `repository`, or left it half done. */
  branchesMoved(repository: Repository): void;
}

export interface PullDialog {
  /** Opens the dialog on the current branch of `repository`. */
  open(repository: Repository): void;
  /** Closes the dialog. */
  close(): void;
}

type OptionName = keyof PullOptions;

/** The options in the order the dialog shows them, each with its label and what it does. */
const OPTIONS: { name: OptionName; label: StringKey; hint: StringKey }[] = [
  { name: "rebase", label: "pullRebase", hint: "pullRebaseHint" },
  { name: "ffOnly", label: "pullFfOnly", hint: "pullFfOnlyHint" },
  { name: "noFf", label: "pullNoFf", hint: "pullNoFfHint" },
  { name: "squash", label: "pullSquash", hint: "pullSquashHint" },
  { name: "noCommit", label: "pullNoCommit", hint: "pullNoCommitHint" },
  { name: "noVerify", label: "pullNoVerify", hint: "pullNoVerifyHint" },
];

/** The options that contradict each other, as the core refuses them: one ticked keeps the other from being ticked. */
const CONTRADICTIONS: [OptionName, OptionName][] = [
  ["rebase", "ffOnly"],
  ["rebase", "noFf"],
  ["rebase", "squash"],
  ["rebase", "noCommit"],
  ["ffOnly", "noFf"],
  ["noFf", "squash"],
];

export function createPullDialog(element: Elements, host: PullDialogHost): PullDialog {
  const view = element<HTMLDialogElement>("pull-dialog");
  const title = element<HTMLElement>("pull-title");
  const remoteSelect = makeSelect(element<HTMLButtonElement>("pull-remote"));
  const branchInput = element<HTMLInputElement>("pull-branch");
  const optionsView = element<HTMLElement>("pull-options");
  const message = element<HTMLElement>("pull-message");
  const pullButton = element<HTMLButtonElement>("pull-start");
  const cancelButton = element<HTMLButtonElement>("pull-cancel");

  let repository: Repository | null = null;
  let plan: PullPlan | null = null;
  /** Tells the answer to the latest read from one that a later one overtook. */
  let latestRead = 0;
  /** Tells the pull of an earlier opening from the dialog shown now. */
  const openings = dialogOpenings();

  element<HTMLElement>("pull-remote-label").textContent = t("pullRemote");
  element<HTMLElement>("pull-branch-label").textContent = t("pullBranch");
  pullButton.textContent = t("pullStart");
  cancelButton.textContent = t("pullCancel");
  const checks = new Map<OptionName, HTMLInputElement>();
  optionsView.replaceChildren(
    ...OPTIONS.map(({ name, label, hint }) => {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.dataset.testid = "pull-option";
      check.dataset.option = name;
      check.addEventListener("change", allowOptions);
      checks.set(name, check);
      const text = document.createElement("span");
      text.textContent = t(label);
      const option = document.createElement("label");
      option.className = "pull-option";
      option.title = t(hint);
      option.append(check, text);
      return option;
    }),
  );

  // The branches of the remote chosen, as it had them when it was last fetched.
  const branches = suggestValues(
    branchInput,
    () => plan?.remotes.find((candidate) => candidate.name === remoteSelect.value)?.branches ?? [],
    { delay: 0 },
  );

  const modal = modalDialog(view, () => {
    branches.forget();
    repository = null;
    plan = null;
    latestRead += 1;
    openings.renew();
  });
  cancelButton.addEventListener("click", close);
  view.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    void startPull();
  });
  remoteSelect.addEventListener("change", () => {
    branches.forget();
    branches.checkForAny();
    allowPull();
  });
  branchInput.addEventListener("input", allowPull);

  function open(toShow: Repository): void {
    openings.renew();
    repository = toShow;
    plan = null;
    title.textContent = t("pullTitle", { branch: "…", name: folderName(toShow.root) });
    title.title = toShow.root;
    remoteSelect.offer([]);
    branchInput.value = "";
    for (const check of checks.values()) {
      check.checked = false;
    }
    allowOptions();
    message.textContent = t("pullReading");
    pullButton.disabled = true;
    modal.open(cancelButton);
    void read(toShow);
  }

  function close(): void {
    modal.close();
  }

  async function read(shown: Repository): Promise<void> {
    const thisRead = ++latestRead;
    try {
      const read = await pullPlan(shown);
      if (thisRead !== latestRead) {
        return;
      }
      plan = read;
      title.textContent = t("pullTitle", { branch: read.branch, name: folderName(shown.root) });
      remoteSelect.offer(read.remotes.map((remote) => ({ value: remote.name, label: remote.name })));
      remoteSelect.value = read.remote ?? "";
      branchInput.value = read.sourceBranch ?? "";
      message.replaceChildren(...(read.remotes.length === 0 ? [emptyState(NO_REMOTE_TO_PULL, "compact")] : []));
      branches.checkForAny();
      allowPull();
      branchInput.focus();
    } catch (error) {
      if (thisRead === latestRead) {
        message.replaceChildren(host.errorView(error));
      }
    }
  }

  /** Keeps each option that contradicts one ticked from being ticked too. */
  function allowOptions(): void {
    for (const [name, check] of checks) {
      check.disabled = CONTRADICTIONS.some(
        ([first, second]) => (first === name && checks.get(second)?.checked) || (second === name && checks.get(first)?.checked),
      );
    }
  }

  function allowPull(): void {
    pullButton.disabled = plan === null || remoteSelect.value === "" || branchInput.value.trim() === "";
  }

  function chosenOptions(): PullOptions {
    const ticked = (name: OptionName): boolean => checks.get(name)?.checked ?? false;
    return {
      rebase: ticked("rebase"),
      ffOnly: ticked("ffOnly"),
      noFf: ticked("noFf"),
      squash: ticked("squash"),
      noCommit: ticked("noCommit"),
      noVerify: ticked("noVerify"),
    };
  }

  async function startPull(): Promise<void> {
    const shown = repository;
    const project = host.project();
    if (shown === null || project === null || pullButton.disabled) {
      return;
    }
    const source = { remote: remoteSelect.value, branch: branchInput.value.trim() };
    pullButton.disabled = true;
    // What runs shows in the line the dialog keeps for the operation.
    message.replaceChildren();
    const action = openings.start();
    let failure: { error: unknown } | null = null;
    try {
      // A pull that stops on a conflict opens the conflicts dialog, and one left half done shows in the status area.
      await pull(project, shown, source, chosenOptions());
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it pulls until the tab stays or closes.
    host.whenOpen(() => {
      action.end();
      host.branchesMoved(shown);
      if (!action.inDialog()) {
        return;
      }
      if (failure === null) {
        close();
      } else {
        message.replaceChildren(host.errorView(failure.error));
        allowPull();
      }
    });
  }

  return { open, close };
}
