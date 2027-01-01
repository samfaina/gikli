// The row of a file with a status, one for every list of files: a sign of the status, the path, then what else there is to say of the
// file. The changes, the files of a commit and of a stash, and the dialogs that list files all draw it here (File row in DESIGN.md).

import type { Change, ChangeStatus, ConflictKind } from "./core";
import { pathNodes } from "./dom";
import { icon, STATUS_SIGNS } from "./icons";
import { splitPath } from "./path-parts";
import type { PathText } from "./path-wrap";
import { t, type StringKey } from "./strings";
import { retitle } from "./tooltip";

/** What a row says of a file. {@link changedFile} makes it from a change. */
export interface ListedFile {
  path: string;
  status: ChangeStatus;
  /** What follows the path: where the file came from, its conflict, its submodule. null when there is nothing to add. */
  details: PathText | null;
}

/** How a list shows its files: how much of the path, and what happens to one that does not fit. */
export interface FileRowOptions {
  /** The folder a tree shows the file under, which its path leaves out; "" for none. */
  folder?: string;
  /** Whether a long path wraps, as in the dialogs, where the user confirms something about it, instead of being cut on one line. */
  wraps?: boolean;
}

const STATUS_LABELS: Record<ChangeStatus, StringKey> = {
  modified: "statusModified",
  added: "statusAdded",
  deleted: "statusDeleted",
  renamed: "statusRenamed",
  copied: "statusCopied",
  untracked: "statusUntracked",
  ignored: "statusIgnored",
  conflicted: "statusConflicted",
};

const CONFLICT_LABELS: Record<ConflictKind, StringKey> = {
  bothModified: "conflictBothModified",
  bothAdded: "conflictBothAdded",
  bothDeleted: "conflictBothDeleted",
  addedByUs: "conflictAddedByUs",
  addedByThem: "conflictAddedByThem",
  deletedByUs: "conflictDeletedByUs",
  deletedByThem: "conflictDeletedByThem",
};

/** The longest folders a line keeps whole, in characters: about the room it keeps for those it cuts (`--size-path-cut`). */
const SHORT_FOLDERS = 5;

/**
 * What the row of the folder at `path` shows in a tree of files: a folder where a file has its sign, so the names of a level line
 * up, then the name of the folder. The icon says nothing the tree does not, so a screen reader does not get it.
 */
export function folderLabel(path: string): HTMLElement[] {
  const sign = document.createElement("span");
  sign.className = "folder-icon";
  sign.append(icon("folder"));
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = path.slice(path.lastIndexOf("/") + 1);
  name.dataset.tooltipPath = path;
  name.title = path;
  return [sign, name];
}

/** What a row says of the file of `change`. */
export function changedFile(change: Change): ListedFile {
  const details = changeDetails(change);
  return {
    path: change.path,
    status: change.status,
    details: details.length === 0 ? null : { text: details.join(" · "), paths: change.originalPath === null ? [] : [change.originalPath] },
  };
}

/**
 * Makes `item` the row of `file`: marks it with the status and the path, and adds the sign of the status, the path and the details after
 * what `item` holds already. Returns the element of the path, for the caller to mark; what goes after them is the caller's to add.
 */
export function fillFileRow(item: HTMLElement, file: ListedFile, { folder = "", wraps = false }: FileRowOptions = {}): HTMLElement {
  item.classList.add("change");
  item.classList.toggle("change-wraps", wraps);
  item.dataset.status = file.status;
  item.dataset.path = file.path;
  const status = t(STATUS_LABELS[file.status]);
  const sign = document.createElement("span");
  sign.className = "change-sign";
  sign.setAttribute("aria-hidden", "true");
  sign.title = status;
  sign.append(icon(STATUS_SIGNS[file.status]));
  // A screen reader gets the word before the path in place of the sign.
  const word = document.createElement("span");
  word.className = "change-word visually-hidden";
  word.textContent = `${status} `;
  item.append(sign, word);

  const path = pathView(file.path, folder, wraps);
  const parts: HTMLElement[] = [path];
  if (file.details === null) {
    path.title = t("fileTooltip", { status, path: file.path });
  } else {
    const { text, paths } = file.details;
    path.title = t("fileTooltipWithDetails", { status, path: file.path, details: text });
    const details = document.createElement("span");
    details.className = "change-detail";
    // A line breaks at a `<wbr>` even where it may not wrap, so one that is cut holds none.
    details.append(...(wraps ? pathNodes(text, paths) : [text]));
    details.title = text;
    // The tooltip keeps whole the path a file came from, which may hold spaces.
    if (paths[0] !== undefined) {
      details.dataset.tooltipNamed = paths[0];
    }
    parts.push(details);
  }
  if (wraps) {
    item.append(flowing(parts));
  } else {
    item.append(...parts);
  }
  return path;
}

/** `parts` as one text with a gap between them, so that each line it wraps to starts where the first does. */
function flowing(parts: HTMLElement[]): HTMLElement {
  const text = document.createElement("span");
  text.className = "change-text";
  for (const part of parts) {
    if (text.hasChildNodes()) {
      const gap = document.createElement("span");
      gap.className = "change-gap";
      gap.textContent = " ";
      text.append(gap);
    }
    text.append(part);
  }
  return text;
}

/**
 * `path` with its folders and its name told apart. On one line, what does not fit goes from the start of the folders first: the line
 * runs from right to left, so that it is cut at its left, and its text is isolated in a `<bdi>` to read as it is (`.change-path`).
 * Folders too short to cut go in the box of the name, which would otherwise leave them more room than they take.
 */
export function pathView(path: string, folder: string, wraps: boolean): HTMLElement {
  const { folders, name } = splitPath(path, folder);
  const view = document.createElement("span");
  view.className = "change-path";
  const text = wraps ? view : document.createElement("bdi");
  if (text !== view) {
    text.dir = "ltr";
    view.append(text);
  }
  const part = (className: string, shown: string): HTMLElement => {
    const element = document.createElement("span");
    element.className = className;
    element.append(...(wraps ? pathNodes(shown) : [shown]));
    return element;
  };
  const named = part("change-name", name);
  if (folders === "") {
    text.append(named);
    return view;
  }
  const above = part("change-folders", folders);
  if (wraps) {
    text.append(above, document.createElement("wbr"), named);
  } else if (folders.length <= SHORT_FOLDERS) {
    named.prepend(above);
    text.append(named);
  } else {
    text.append(above, named);
  }
  return view;
}

/**
 * Titles `heading` with `path` on one line, between what `before` and `after` say of it, with the whole in its tooltip
 * (`.path-title` in styles.css).
 */
export function showPathTitle(
  heading: HTMLElement,
  path: string,
  { before = "", after = "", original }: { before?: string; after?: string; original?: string } = {},
): void {
  const part = (className: string, text: string): HTMLElement[] => {
    if (text === "") {
      return [];
    }
    const made = document.createElement("span");
    made.className = className;
    made.textContent = text;
    return [made];
  };
  heading.classList.add("path-title");
  // As wide as what it says, so the tooltip comes at the words and not over the blank of the header. It is the same element from
  // one title to the next, so a tooltip over it says the new one.
  let text = heading.querySelector<HTMLElement>(":scope > .path-title-text");
  if (text === null) {
    text = document.createElement("span");
    text.className = "path-title-text";
    heading.replaceChildren(text);
  }
  text.replaceChildren(...part("path-title-before", before), pathView(path, "", false), ...part("path-title-after", after));
  // What its tooltip takes for paths, whole: the path of the title and, where `after` names it, the one the file came from.
  text.dataset.tooltipPath = path;
  if (original === undefined) {
    delete text.dataset.tooltipNamed;
  } else {
    text.dataset.tooltipNamed = original;
  }
  retitle(text, `${before}${path}${after}`);
}

/** What else a row says about a change: where it came from, the conflict, the submodule. */
function changeDetails(change: Change): string[] {
  const details: string[] = [];
  if (change.originalPath !== null) {
    details.push(t(change.status === "copied" ? "copiedFrom" : "renamedFrom", { path: change.originalPath }));
  }
  if (change.conflict !== null) {
    details.push(t(CONFLICT_LABELS[change.conflict]));
  }
  if (change.submodule !== null) {
    const state: string[] = [];
    if (change.submodule.commitChanged) {
      state.push(t("submoduleCommitChanged"));
    }
    if (change.submodule.hasTrackedChanges) {
      state.push(t("submoduleTrackedChanges"));
    }
    if (change.submodule.hasUntrackedFiles) {
      state.push(t("submoduleUntrackedFiles"));
    }
    details.push(state.length === 0 ? t("submodule") : t("submoduleWithState", { state: state.join(", ") }));
  }
  return details;
}
