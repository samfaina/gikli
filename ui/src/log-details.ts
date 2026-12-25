// The card beside the log's graph: the details of the selected commit, then the files it changed, as a tree or a list and
// against each parent of a merge. The core reads both; this draws them.

import { STATUS_LABELS } from "./changes-list";
import {
  commitChanges,
  commitDetails,
  setCommitChangesGrouping,
  settings,
  type ChangeGrouping,
  type ChangeNode,
  type ChangeStatus,
  type CommitChanges,
  type CommitDetails,
  type Repository,
} from "./core";
import { type Elements } from "./dom";
import { emptyState, plainFact } from "./empty-state";
import { logUnselected } from "./empty-states";
import { toggleAction } from "./header-actions";
import { iconButton, labelWithIcon } from "./icons";
import { t, type StringKey } from "./strings";

/** What the panes need from the log around them. */
export interface CommitPanesHost {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** Selects the commit `hash` in the log. */
  goToCommit(hash: string): void;
  /** Opens the history of the file at `path` in `repository`. */
  showFileHistory(repository: Repository, path: string): void;
}

/** The panes of the selected commit. */
export interface CommitPanes {
  /** Shows what the commit `hash` of `repository` changed and its details, or nothing when null. */
  show(repository: Repository | null, hash: string | null): void;
  /** Sets what the card says with no commit selected: to select one, only when the log lists any, as its last read found. */
  showUnselected(anyListed: boolean): void;
}

/** The branches containing a commit that show before "Show all". */
const BRANCHES_SHOWN = 6;
/** How many characters of a hash the log shows where the whole one does not fit. */
export const SHORT_HASH_LENGTH = 8;

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The card beside the commit list, in the elements of index.html that hold it. */
export function createCommitPanes(element: Elements, host: CommitPanesHost): CommitPanes {
  const empty = element<HTMLElement>("log-side-empty");
  const changesSection = element<HTMLElement>("log-changes");
  const changesTitle = element<HTMLElement>("log-changes-title");
  const groupingButton = element<HTMLButtonElement>("log-changes-grouping");
  const changesView = element<HTMLElement>("log-changes-content");
  const detailsView = element<HTMLElement>("log-details");

  let shown: { repository: Repository; hash: string } | null = null;
  let grouping: ChangeGrouping = "folder";
  /** Tells the answer to the latest read from one that a later selection overtook. */
  let latestRead = 0;

  changesTitle.textContent = t("logChangedFiles");
  groupingButton.addEventListener("click", () => void changeGrouping());
  // Pressed while the files are grouped by folder, as the toggle of the header of Changes.
  const showGrouping = toggleAction(groupingButton, "folder-tree", t("groupByFolder"), grouping === "folder");
  void settings().then((current) => {
    grouping = current.commitChangesGrouping;
    showGrouping(grouping === "folder");
  });
  clear();

  /** With no commit selected, the card says so once the log is read, and nothing else. */
  function clear(): void {
    empty.hidden = false;
    changesSection.hidden = true;
    detailsView.hidden = true;
    changesView.replaceChildren();
    detailsView.replaceChildren();
    groupingButton.disabled = true;
  }

  function showUnselected(anyListed: boolean): void {
    empty.replaceChildren(emptyState(logUnselected(anyListed), "compact"));
  }

  function show(repository: Repository | null, hash: string | null): void {
    latestRead += 1;
    shown = repository === null || hash === null ? null : { repository, hash };
    if (shown === null) {
      clear();
      return;
    }
    void read(shown.repository, shown.hash, latestRead);
  }

  async function read(repository: Repository, hash: string, thisRead: number): Promise<void> {
    const [changes, details] = await Promise.allSettled([
      commitChanges(repository, hash),
      commitDetails(repository, hash),
    ]);
    if (thisRead !== latestRead) {
      return;
    }
    // Shown once there is something to show, so the card never flashes empty sections.
    groupingButton.disabled = false;
    empty.hidden = true;
    changesSection.hidden = false;
    detailsView.hidden = false;
    changesView.replaceChildren(
      changes.status === "fulfilled" ? changesContent(repository, changes.value) : host.errorView(changes.reason),
    );
    detailsView.replaceChildren(
      details.status === "fulfilled" ? detailsContent(details.value) : host.errorView(details.reason),
    );
  }

  /** Saves the other arrangement of the changed files, and shows them so. */
  async function changeGrouping(): Promise<void> {
    groupingButton.disabled = true;
    try {
      const saved = await setCommitChangesGrouping(grouping === "folder" ? "flat" : "folder");
      grouping = saved.commitChangesGrouping;
      showGrouping(grouping === "folder");
      if (shown !== null) {
        latestRead += 1;
        await read(shown.repository, shown.hash, latestRead);
      }
    } catch (error) {
      changesView.replaceChildren(host.errorView(error));
    } finally {
      groupingButton.disabled = shown === null;
    }
  }

  /** The changed files, under a title for each parent when there are several. */
  function changesContent(repository: Repository, perParent: CommitChanges[]): HTMLElement {
    const showHistory = (path: string): void => host.showFileHistory(repository, path);
    const content = document.createElement("div");
    for (const against of perParent) {
      if (perParent.length > 1 && against.parent !== null) {
        const title = document.createElement("h4");
        title.className = "log-parent-title";
        // The hash keeps its Mono face and case in the uppercase label.
        const hash = document.createElement("span");
        hash.className = "log-parent-hash";
        hash.textContent = against.parent.slice(0, SHORT_HASH_LENGTH);
        const [before, after] = t("logAgainstParent", { parent: "\u0000" }).split("\u0000");
        title.append(before ?? "", hash, after ?? "");
        content.append(title);
      }
      content.append(
        against.group.nodes.length === 0 ? plainFact("logNoChangedFiles") : nodesView(against.group.nodes, showHistory),
      );
    }
    return content;
  }

  function detailsContent(details: CommitDetails): HTMLElement {
    const content = document.createElement("div");
    const message = document.createElement("pre");
    message.className = "log-message-text";
    message.dataset.testid = "log-details-message";
    for (const part of details.message) {
      message.append(part.commit === null ? part.text : commitLink(part.text, part.commit));
    }
    const fields = document.createElement("dl");
    const hash = document.createElement("span");
    hash.className = "log-hash-value";
    hash.textContent = details.hash;
    field(fields, t("logDetailsHash"), hash);
    field(fields, t("logDetailsAuthor"), t("logDetailsPerson", { name: details.author, email: details.authorEmail }));
    field(fields, t("logDetailsDate"), dateValue(dates.format(new Date(details.authoredAt * 1000))));
    // An amended, rebased or cherry-picked commit was committed later than it was written.
    if (details.committerDiffers || details.committedAt !== details.authoredAt) {
      const person = t("logDetailsPerson", { name: details.committer, email: details.committerEmail });
      const date = dates.format(new Date(details.committedAt * 1000));
      field(fields, t("logDetailsCommitter"), withDate(t("logDetailsCommitted", { person, date }), date));
    }
    field(fields, t("logDetailsBranches"), branchesView(details));
    content.append(message, fields);
    return content;
  }

  /** The branches that contain the commit: the first few, and a button that shows them all. */
  function branchesView(details: CommitDetails): HTMLElement {
    const list = document.createElement("span");
    list.className = "log-branch-list";
    list.dataset.testid = "log-details-branches";
    if (details.branches.length === 0) {
      list.textContent = t("logNoBranches");
      return list;
    }
    const chips = details.branches.map((branch) => {
      const chip = document.createElement("span");
      chip.className = `log-label log-label-${branch.kind}`;
      chip.textContent = branch.name;
      chip.title = branch.name;
      return chip;
    });
    list.append(...chips.slice(0, BRANCHES_SHOWN));
    if (chips.length > BRANCHES_SHOWN) {
      const showAll = document.createElement("button");
      showAll.type = "button";
      // It reveals and leads nowhere, so it is a button and not a link.
      showAll.className = "button-ghost";
      showAll.dataset.testid = "log-details-show-all-branches";
      labelWithIcon(showAll, "chevron-down", t("logShowAllBranches", { count: String(chips.length) }));
      showAll.addEventListener("click", () => {
        showAll.remove();
        list.append(...chips.slice(BRANCHES_SHOWN));
      });
      list.append(showAll);
    }
    return list;
  }

  /** `text`, a hash in a message, as a link to the commit `hash`. */
  function commitLink(text: string, hash: string): HTMLElement {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "log-commit-link";
    link.textContent = text;
    link.title = hash;
    link.addEventListener("click", () => host.goToCommit(hash));
    return link;
  }

  return { show, showUnselected };
}

/** A button that shows the history of the file at `path`: an icon button, named after the file. */
export function historyButton(path: string, showHistory: (path: string) => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "file-history-button";
  button.dataset.testid = "show-file-history";
  iconButton(button, "history", t("logShowFileHistoryOf", { path }));
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    showHistory(path);
  });
  button.addEventListener("dblclick", (event) => event.stopPropagation());
  return button;
}

/** A date of the details, whose figures keep their width (see The Tabular Rule in DESIGN.md). */
function dateValue(date: string): HTMLElement {
  const value = document.createElement("span");
  value.className = "log-detail-date";
  value.textContent = date;
  return value;
}

/** `text`, which ends with `date` somewhere, with the date as a `dateValue` and the rest as it is. */
function withDate(text: string, date: string): Node {
  const at = text.lastIndexOf(date);
  if (at < 0) {
    return document.createTextNode(text);
  }
  const value = document.createDocumentFragment();
  value.append(text.slice(0, at), dateValue(date), text.slice(at + date.length));
  return value;
}

/** Adds the field `name` with its `value` to the description `list`. */
function field(list: HTMLElement, name: string, value: string | Node): void {
  const term = document.createElement("dt");
  term.textContent = name;
  const description = document.createElement("dd");
  description.append(value);
  list.append(term, description);
}

/** The letters of the statuses of a changed file, where a list has no room for the word. */
const STATUS_LETTERS: Record<ChangeStatus, StringKey> = {
  modified: "statusLetterModified",
  added: "statusLetterAdded",
  deleted: "statusLetterDeleted",
  renamed: "statusLetterRenamed",
  copied: "statusLetterCopied",
  untracked: "statusLetterUntracked",
  ignored: "statusLetterIgnored",
  conflicted: "statusLetterConflicted",
};

/** The status of a changed file as a letter in its status color, the word in its tooltip. */
export function statusLetter(status: ChangeStatus): HTMLElement {
  const letter = document.createElement("span");
  letter.className = "change-letter";
  letter.textContent = t(STATUS_LETTERS[status]);
  letter.title = t(STATUS_LABELS[status]);
  return letter;
}

/** A line of `text` that stands in a pane for what it has nothing of. */
export function note(text: string): HTMLElement {
  const view = document.createElement("p");
  view.className = "log-side-note";
  view.textContent = text;
  return view;
}

/**
 * The changed files as a tree of folders, or a list when there are no folders among `nodes`. A file
 * `inFolder` shows by its name, under its folder, and each one offers `showHistory` of its path.
 */
function nodesView(nodes: ChangeNode[], showHistory: (path: string) => void, inFolder = false): HTMLElement {
  const list = document.createElement("ul");
  for (const node of nodes) {
    const item = document.createElement("li");
    if (node.kind === "folder") {
      const name = document.createElement("span");
      name.className = "folder-name";
      name.textContent = node.path.slice(node.path.lastIndexOf("/") + 1);
      name.title = node.path;
      item.append(name, nodesView(node.children, showHistory, true));
    } else {
      item.className = "change";
      item.dataset.status = node.status;
      const path = document.createElement("span");
      path.className = "change-path";
      const shownPath = inFolder ? node.path.slice(node.path.lastIndexOf("/") + 1) : node.path;
      path.textContent =
        node.originalPath === null ? shownPath : t("logRenamedFrom", { path: shownPath, from: node.originalPath });
      path.title = node.path;
      item.append(statusLetter(node.status), path, historyButton(node.path, showHistory));
    }
    list.append(item);
  }
  return list;
}
