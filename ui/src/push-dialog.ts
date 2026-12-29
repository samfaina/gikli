// The push dialog: the Repository, its current branch and the remote branch it goes to, as a tree,
// with the commits the push would send and what each one changed. The user can change or create the
// target, choose which tags go along, and define a remote when there is none. The core reads and
// pushes; this draws it.

import type { MergeView } from "@codemirror/merge";

import {
  addRemote,
  commitChanges,
  isFailure,
  push,
  pushPlan,
  revisionFileDiff,
  type Change,
  type ChangeNode,
  type ListedCommit,
  type PushPlan,
  type PushTags,
  type PushTarget,
  type Repository,
} from "./core";
import { createDiffPreview } from "./diff-view";
import { dialogOpenings, type ClosingTab } from "./tab-lifecycle";
import { folderName, pointAt, type Elements } from "./dom";
import { emptyState, plainFact } from "./empty-state";
import { pushEmpty } from "./empty-states";
import { changedFile, fillFileRow } from "./file-row";
import { modalDialog } from "./modal-dialog";
import { fillCommitRow } from "./listed-commit";
import { note } from "./log-details";
import { showPlates } from "./row-plate";
import { makeSelect } from "./select";
import { t } from "./strings";

/** What the push dialog needs from the window around it. */
export interface PushDialogHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The dialog closed. */
  closed(): void;
  /** The push or the new remote changed the branches of `repository`. */
  branchesMoved(repository: Repository): void;
  /**
   * `target`, the upstream of the current branch of `repository`, rejected its push with `tags`, as it has incoming
   * commits, so the user chooses how to integrate them. `pushed` runs once the push went through after all.
   */
  pushRejected(repository: Repository, target: PushTarget, tags: PushTags, pushed: () => void): void;
}

export interface PushDialog {
  /** Shows what a push of the current branch of `repository` would send. */
  open(repository: Repository): void;
  /** Closes the dialog. */
  close(): void;
}

/** How long the target waits for the user to stop typing before the commits are read again. */
const TARGET_TYPING_PAUSE_MS = 300;

export function createPushDialog(element: Elements, host: PushDialogHost): PushDialog {
  const view = element<HTMLDialogElement>("push-dialog");
  const title = element<HTMLElement>("push-title");
  const repositoryName = element<HTMLElement>("push-repository");
  const branchName = element<HTMLElement>("push-branch");
  const targetView = element<HTMLElement>("push-target");
  const remoteSelect = makeSelect(element<HTMLButtonElement>("push-remote"));
  const targetBranch = element<HTMLInputElement>("push-target-branch");
  const newBadge = element<HTMLElement>("push-new-branch");
  const defineView = element<HTMLElement>("push-define-remote");
  const defineName = element<HTMLInputElement>("push-define-name");
  const defineUrl = element<HTMLInputElement>("push-define-url");
  const defineButton = element<HTMLButtonElement>("push-define");
  const message = element<HTMLElement>("push-message");
  const nothing = element<HTMLElement>("push-nothing");
  const commitList = element<HTMLElement>("push-commits");
  const filesTitle = element<HTMLElement>("push-files-title");
  const files = element<HTMLElement>("push-files");
  const previewTitle = element<HTMLElement>("push-preview-title");
  const preview = element<HTMLElement>("push-preview");
  const tagsCheck = element<HTMLInputElement>("push-tags");
  const tagsChoice = makeSelect(element<HTMLButtonElement>("push-tags-choice"));
  const pushButton = element<HTMLButtonElement>("push-start");
  const cancelButton = element<HTMLButtonElement>("push-cancel");

  let repository: Repository | null = null;
  let plan: PushPlan | null = null;
  let selected: ListedCommit | null = null;
  let merge: MergeView | null = null;
  let typingPause: number | undefined;
  /** Tell the answer to the latest read from one that a later one overtook. */
  let latestRead = 0;
  let latestSelection = 0;
  let latestFile = 0;
  /** Tells the push of an earlier opening from the dialog shown now. */
  const openings = dialogOpenings();

  title.textContent = t("pushTitle");
  cancelButton.textContent = t("pushCancel");
  pushButton.textContent = t("pushStart");
  newBadge.textContent = t("pushNewBranch");
  newBadge.title = t("pushNewBranchHint");
  remoteSelect.setAttribute("aria-label", t("pushRemote"));
  remoteSelect.title = t("pushRemote");
  targetBranch.setAttribute("aria-label", t("pushTargetBranch"));
  targetBranch.title = t("pushTargetBranch");
  element<HTMLElement>("push-define-text").textContent = t("pushNoRemote");
  element<HTMLElement>("push-define-name-label").textContent = t("pushDefineName");
  element<HTMLElement>("push-define-url-label").textContent = t("pushDefineUrl");
  defineButton.textContent = t("pushDefine");
  element<HTMLElement>("push-tags-label").textContent = t("pushTags");
  tagsChoice.setAttribute("aria-label", t("pushTagsChoice"));
  tagsChoice.offer([
    { value: "all", label: t("pushTagsAll") },
    { value: "currentBranch", label: t("pushTagsCurrentBranch") },
  ]);
  filesTitle.textContent = t("pushChangedFiles");
  previewTitle.textContent = t("pushFileChanges");

  const modal = modalDialog(view, forget);
  cancelButton.addEventListener("click", close);
  view.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    void startPush();
  });
  defineButton.addEventListener("click", () => void defineRemote());
  // Enter in the fields that define a remote defines it, where in the form it would push.
  for (const input of [defineName, defineUrl]) {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        void defineRemote();
      }
    });
  }
  remoteSelect.addEventListener("change", () => void read(chosenTarget()));
  targetBranch.addEventListener("input", () => {
    // Until the commits of the typed target are read, Push would still send to the one before.
    latestRead += 1;
    pushButton.disabled = true;
    window.clearTimeout(typingPause);
    typingPause = window.setTimeout(() => void read(chosenTarget()), TARGET_TYPING_PAUSE_MS);
  });
  // "Push tags" is off by default; what it sends is chosen once it is on.
  tagsCheck.addEventListener("change", () => {
    tagsChoice.disabled = !tagsCheck.checked;
  });
  commitList.addEventListener("keydown", onKey);

  function open(toShow: Repository): void {
    openings.renew();
    repository = toShow;
    plan = null;
    tagsCheck.checked = false;
    tagsChoice.value = "all";
    tagsChoice.disabled = true;
    repositoryName.textContent = folderName(toShow.root);
    repositoryName.title = toShow.root;
    branchName.textContent = "";
    defineName.value = "origin";
    defineUrl.value = "";
    modal.open(cancelButton);
    // Push starts on the commits it sends, which the arrow keys go through, rather than on its first field, the remote.
    commitList.focus();
    void read(null);
  }

  function close(): void {
    modal.close();
  }

  /** Forgets the push the dialog showed, once it closed. */
  function forget(): void {
    openings.renew();
    window.clearTimeout(typingPause);
    repository = null;
    plan = null;
    latestRead += 1;
    select(null);
    commitList.replaceChildren();
    sayNothing(null);
    host.closed();
  }

  /** The target the user set in the tree. */
  function chosenTarget(): PushTarget {
    return { remote: remoteSelect.value, branch: targetBranch.value.trim() };
  }

  /** Reads what a push to `target` would send, or to the branch the core picks when it is null. */
  async function read(target: PushTarget | null): Promise<void> {
    window.clearTimeout(typingPause);
    if (repository === null) {
      return;
    }
    const shown = repository;
    const thisRead = ++latestRead;
    message.textContent = t("pushReading");
    pushButton.disabled = true;
    try {
      const read = await pushPlan(shown, target);
      if (thisRead !== latestRead) {
        return;
      }
      plan = read;
      draw(read, target === null);
    } catch (error) {
      if (thisRead === latestRead) {
        plan = null;
        message.replaceChildren(host.errorView(error));
        commitList.replaceChildren();
        sayNothing(null);
        newBadge.hidden = true;
        select(null);
      }
    }
  }

  /** Shows `read`, and the target it goes to in the tree when the core picked it: `fromCore`. */
  function draw(read: PushPlan, fromCore: boolean): void {
    branchName.textContent = read.branch;
    const target = read.target;
    targetView.hidden = target === null;
    defineView.hidden = target !== null;
    if (fromCore && target !== null) {
      remoteSelect.offer(read.remotes.map((remote) => ({ value: remote, label: remote })));
      remoteSelect.value = target.remote;
      targetBranch.value = target.branch;
    }
    newBadge.hidden = !read.newBranch;
    pushButton.disabled = target === null;
    message.textContent =
      target === null || read.commits.length === 0
        ? ""
        : read.commits.length === 1
          ? t("pushOneCommit", { target: `${target.remote}/${target.branch}` })
          : t("pushCommitCount", { count: String(read.commits.length), target: `${target.remote}/${target.branch}` });
    drawCommits(read.commits);
    sayNothing(target === null || read.commits.length > 0 ? null : emptyState(pushEmpty(read.branch, target, read.newBranch), "full"));
    select(read.commits.find((commit) => commit.hash === selected?.hash) ?? read.commits[0] ?? null);
  }

  /**
   * Shows `said`, that there is nothing to send, in place of the commits, the files and the diff, or brings them back for null. The
   * dialog is as high as its content meanwhile.
   */
  function sayNothing(said: HTMLElement | null): void {
    // The commits go with the focus the dialog starts with: the first field takes it, as in a form with no commits to go through.
    const focused = said !== null && document.activeElement === commitList;
    nothing.replaceChildren(...(said === null ? [] : [said]));
    view.toggleAttribute("data-empty", said !== null);
    if (focused) {
      remoteSelect.focus();
    }
  }

  function drawCommits(commits: ListedCommit[]): void {
    commitList.replaceChildren(
      ...commits.map((commit, index) => {
        const row = document.createElement("div");
        row.className = "push-commit list-row";
        row.dataset.testid = "push-commit";
        row.dataset.index = String(index);
        row.dataset.hash = commit.hash;
        row.setAttribute("role", "option");
        row.id = `${commitList.id}-${commit.hash}`;
        // A commit someone else wrote carries `*`, so the user notices they publish another's work.
        const subject = fillCommitRow(row, commit);
        if (commit.byOtherAuthor) {
          subject.textContent = `* ${commit.subject}`;
          subject.dataset.testid = "push-commit-other-author";
          subject.title = t("pushOtherAuthor", { author: commit.author });
        }
        row.addEventListener("click", () => {
          select(commit);
          commitList.focus();
        });
        return row;
      }),
    );
  }

  function onKey(event: KeyboardEvent): void {
    const commits = plan?.commits ?? [];
    if (commits.length === 0 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
      return;
    }
    event.preventDefault();
    const from = selected === null ? -1 : commits.indexOf(selected);
    const to = Math.min(Math.max(from + (event.key === "ArrowDown" ? 1 : -1), 0), commits.length - 1);
    select(commits[to] ?? null);
  }

  /** Selects `commit`, listing the files it changed and showing the changes of the first. */
  function select(commit: ListedCommit | null): void {
    selected = commit;
    const thisSelection = ++latestSelection;
    const rows = [...commitList.children] as HTMLElement[];
    const isShown = (row: HTMLElement): boolean => row.dataset.hash === commit?.hash;
    showPlates(rows, isShown);
    pointAt(commitList, rows.find(isShown));
    for (const row of rows) {
      const isSelected = isShown(row);
      row.setAttribute("aria-selected", String(isSelected));
      if (isSelected) {
        row.scrollIntoView({ block: "nearest" });
      }
    }
    showFile(null, null);
    files.replaceChildren();
    if (commit !== null && repository !== null) {
      void listFiles(repository, commit, thisSelection);
    }
  }

  async function listFiles(shown: Repository, commit: ListedCommit, thisSelection: number): Promise<void> {
    let changed: Change[];
    try {
      // The core lists the changes against the first parent first.
      const changes = (await commitChanges(shown, commit.hash))[0];
      changed = changes === undefined ? [] : changedFiles(changes.group.nodes);
    } catch (error) {
      if (thisSelection === latestSelection) {
        files.replaceChildren(host.errorView(error));
      }
      return;
    }
    if (thisSelection !== latestSelection) {
      return;
    }
    if (changed.length === 0) {
      files.replaceChildren(plainFact("logNoChangedFiles"));
      return;
    }
    const listed = document.createElement("ul");
    for (const change of changed) {
      const item = document.createElement("li");
      item.className = "push-file list-row";
      item.dataset.testid = "push-file";
      fillFileRow(item, changedFile(change), { wraps: true });
      item.addEventListener("click", () => showFile(commit, change.path));
      listed.append(item);
    }
    files.replaceChildren(listed);
    showFile(commit, changed[0]?.path ?? null);
  }

  /** Shows what `commit` changed in the file at `path`, or nothing when either is null. */
  function showFile(commit: ListedCommit | null, path: string | null): void {
    const thisFile = ++latestFile;
    merge?.destroy();
    merge = null;
    preview.replaceChildren();
    showPlates([...files.querySelectorAll<HTMLElement>(".push-file")], (item) => item.dataset.path === path);
    if (commit !== null && path !== null && repository !== null) {
      void readFile(repository, commit, path, thisFile);
    }
  }

  async function readFile(shown: Repository, commit: ListedCommit, path: string, thisFile: number): Promise<void> {
    try {
      const diff = await revisionFileDiff(shown, commit.hash, path);
      if (thisFile !== latestFile) {
        return;
      }
      if (diff.content.kind === "binary") {
        preview.replaceChildren(note(t("diffBinaryFile")));
      } else if (diff.content.kind === "folder") {
        preview.replaceChildren(note(t("diffFolder")));
      } else {
        merge = createDiffPreview(preview, diff.content);
      }
    } catch (error) {
      if (thisFile === latestFile) {
        preview.replaceChildren(host.errorView(error));
      }
    }
  }

  async function startPush(): Promise<void> {
    const shown = repository;
    const target = plan?.target ?? null;
    if (shown === null || target === null) {
      return;
    }
    const tags: PushTags = tagsCheck.checked ? (tagsChoice.value as PushTags) : "none";
    pushButton.disabled = true;
    // What runs shows in the line the dialog keeps for the operation.
    message.replaceChildren();
    const action = openings.start();
    let failure: { error: unknown } | null = null;
    try {
      await push(shown, target, tags);
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it pushes until the tab stays or closes.
    host.whenOpen(() => {
      action.end();
      host.branchesMoved(shown);
      if (!action.inDialog()) {
        return;
      }
      if (failure === null) {
        close();
        return;
      }
      const { error } = failure;
      message.replaceChildren(host.errorView(error));
      pushButton.disabled = false;
      if (isFailure(error) && error.kind === "pushRejected") {
        host.pushRejected(shown, target, tags, () => {
          if (action.inDialog()) {
            close();
          }
        });
      }
    });
  }

  /** Defines the remote the user named, fetches it, and reads the push again with it. */
  async function defineRemote(): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    defineButton.disabled = true;
    message.textContent = t("pushDefining");
    const action = openings.start();
    let failure: { error: unknown } | null = null;
    try {
      await addRemote(shown, defineName.value.trim(), defineUrl.value);
    } catch (error) {
      failure = { error };
    }
    // While its tab is closing, the dialog goes on saying that it defines the remote until the tab stays or closes.
    const allowDefine = (): void => {
      defineButton.disabled = false;
    };
    host.whenOpen(() => {
      action.end();
      if (failure === null) {
        host.branchesMoved(shown);
      }
      if (!action.inDialog()) {
        allowDefine();
      } else if (failure === null) {
        void read(null).finally(allowDefine);
      } else {
        message.replaceChildren(host.errorView(failure.error));
        allowDefine();
      }
    }, allowDefine);
  }

  return { open, close };
}

/** The files among `nodes`, folders opened, in their order. */
function changedFiles(nodes: ChangeNode[]): Change[] {
  return nodes.flatMap((node) => (node.kind === "folder" ? changedFiles(node.children) : [node]));
}
