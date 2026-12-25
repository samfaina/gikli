// The stashes tab: the stashes of a Repository, newest first, the files the selected one holds, and
// the diff of the selected file against the local version or the parent commit. From there the user
// brings a stash back through the unstash dialog, and drops one stash or clears them all, after
// confirming. The core reads and changes all of it; this draws it.

import type { MergeView } from "@codemirror/merge";

import {
  clearStashes,
  dropStash,
  setStashDiffAgainst,
  settings,
  stashes,
  stashFileDiff,
  stashFiles,
  type ChangeGroup,
  type ChangeNode,
  type Repository,
  type Stash,
  type StashDiffBase,
  type Stashes,
} from "./core";
import { STATUS_LABELS } from "./changes-list";
import { createDiffPreview } from "./diff-view";
import { type Elements } from "./dom";
import type { ClosingTab, TabLifecycle } from "./tab-lifecycle";
import { headerAction, renameAction } from "./header-actions";
import { cell } from "./listed-commit";
import { stepSelection } from "./list-step";
import { note } from "./log-details";
import { showPlates } from "./row-plate";
import { ask, type Question } from "./question-dialog";
import { STASH_UNAVAILABLE_LABELS } from "./stash-dialog";
import { makeSelect } from "./select";
import { t } from "./strings";

/** What the stashes tab needs from the window around it. */
export interface StashesViewHost extends ClosingTab {
  /** Reads the stashes of `repository` again with `read`, as {@link TabLifecycle.read} says when, so that a kept tab reads it once. */
  readAgain(repository: Repository, read: () => void): void;
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The stashes opened, and are the view in view. */
  opened(): void;
  /** The stashes closed, as with Escape: the view they leave takes another's place. */
  closed(): void;
  /** Opens the stash dialog on `repository`. */
  newStash(repository: Repository): void;
  /** Opens the unstash dialog on `stash` of `repository`. */
  unstash(repository: Repository, stash: Stash): void;
}

export interface StashesView {
  /** Shows the stashes of `repository`. */
  open(repository: Repository): void;
  /** Reads the stashes of `repository` again, when the view shows them and is on screen. */
  refreshIfShown(repository: Repository): void;
  /** Closes the stashes. */
  close(): void;
}

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });

/** Whether `a` and `b` are the same stashes, by the same names, in the same order. */
function sameStashes(a: Stash[], b: Stash[]): boolean {
  return a.length === b.length && a.every((stash, index) => stash.hash === b[index]?.hash && stash.name === b[index]?.name);
}

/**
 * What gikli asks before it drops `stash`, in the Stashes and in the notification of a stash that was kept, which names its
 * Repository, `repository`, where the Project holds several: it may not be the one in view.
 */
export function dropStashQuestion(stash: Pick<Stash, "name" | "message">, repository: string | null = null): Question {
  return {
    about: "dropStash",
    title: repository === null ? t("dropStashTitle", { name: stash.name }) : t("dropStashTitleIn", { name: stash.name, repository }),
    paths: repository === null ? [] : [repository],
    explanation: t("dropStashExplanation", { message: stash.message }),
    action: t("dropStashConfirm"),
    loses: true,
  };
}

export function createStashesView(element: Elements, host: StashesViewHost): StashesView {
  const view = element<HTMLElement>("stashes");
  const title = element<HTMLElement>("stashes-title");
  const againstSelect = makeSelect(element<HTMLButtonElement>("stashes-against"));
  const newButton = element<HTMLButtonElement>("stashes-new");
  const unstashButton = element<HTMLButtonElement>("stashes-unstash");
  const dropButton = element<HTMLButtonElement>("stashes-drop");
  const clearButton = element<HTMLButtonElement>("stashes-clear");
  const refreshButton = element<HTMLButtonElement>("stashes-refresh");
  const message = element<HTMLElement>("stashes-message");
  const list = element<HTMLElement>("stashes-list");
  const files = element<HTMLElement>("stashes-files");
  const filesTitle = element<HTMLElement>("stashes-files-title");
  const previewTitle = element<HTMLElement>("stashes-preview-title");
  const preview = element<HTMLElement>("stashes-preview");

  let repository: Repository | null = null;
  let listed: Stashes | null = null;
  let selected: Stash | null = null;
  let selectedPath: string | null = null;
  let merge: MergeView | null = null;
  /** Tell the answer to the latest read from one that a later one overtook. */
  let latestRead = 0;
  let latestSelection = 0;
  let latestFile = 0;

  element<HTMLElement>("stashes-against-label").textContent = t("stashesAgainst");
  againstSelect.offer([
    { value: "local", label: t("stashesAgainstLocal") },
    { value: "parent", label: t("stashesAgainstParent") },
  ]);
  headerAction(newButton, "archive", t("stashOpen"));
  // Unstash… and Drop act on the stash selected, which their tooltips name once there is one, with the key that does the same.
  headerAction(unstashButton, "archive-restore", t("stashesUnstash"), { keys: "Enter" });
  headerAction(dropButton, "archive-x", t("stashesDrop"), { keys: "Delete" });
  headerAction(clearButton, "list-x", t("stashesClearAction"));
  headerAction(refreshButton, "refresh-cw", t("stashesRefresh"));
  filesTitle.textContent = t("stashesFiles");
  list.setAttribute("aria-label", t("stashesTitle"));
  previewTitle.textContent = t("stashesPreview");
  newButton.addEventListener("click", () => {
    if (repository !== null) {
      host.newStash(repository);
    }
  });
  unstashButton.addEventListener("click", unstash);
  dropButton.addEventListener("click", () => void drop());
  clearButton.addEventListener("click", () => void clear());
  refreshButton.addEventListener("click", () => void read());
  againstSelect.addEventListener("change", () => void changeAgainst());
  list.addEventListener("keydown", onKey);
  view.addEventListener("keydown", (event) => {
    // Held down after a question it cancelled, Escape leaves the view open.
    if (event.key === "Escape" && !event.repeat && (event.target === list || files.contains(event.target as Node))) {
      event.preventDefault();
      close();
    }
  });

  function open(toShow: Repository): void {
    if (repository?.root !== toShow.root) {
      selected = null;
      selectedPath = null;
    }
    repository = toShow;
    title.textContent = t("stashesTitle");
    if (view.hidden) {
      view.hidden = false;
      host.opened();
    }
    void settings().then((current) => {
      againstSelect.value = current.stashDiffAgainst;
    });
    void read();
    list.focus();
  }

  function refreshIfShown(changed: Repository): void {
    // Out of view, as under another view or another Project tab, they are read again once they come back.
    if (repository?.root === changed.root && view.getClientRects().length > 0) {
      void read();
    }
  }

  function close(): void {
    if (view.hidden) {
      return;
    }
    repository = null;
    listed = null;
    latestRead += 1;
    select(null);
    list.replaceChildren();
    view.hidden = true;
    host.closed();
  }

  /** Reads the stashes again, keeping the one selected when it is still there. */
  async function read(): Promise<void> {
    if (repository === null) {
      return;
    }
    const shown = repository;
    const thisRead = ++latestRead;
    let read: Stashes;
    try {
      read = await stashes(shown);
    } catch (error) {
      if (thisRead === latestRead) {
        listed = null;
        message.replaceChildren(host.errorView(error));
        list.replaceChildren();
        markEmpty(true);
        select(null);
      }
      return;
    }
    if (thisRead !== latestRead) {
      return;
    }
    const same = listed !== null && listed.unavailable === read.unavailable && sameStashes(listed.entries, read.entries);
    if (read.unavailable !== null) {
      message.replaceChildren(emptyNote(t(STASH_UNAVAILABLE_LABELS[read.unavailable])));
    } else if (read.entries.length === 0) {
      message.replaceChildren(emptyNote(t("stashesEmpty"), t("stashesEmptyHint")));
    } else {
      message.replaceChildren();
    }
    markEmpty(read.entries.length === 0);
    if (same && selected !== null) {
      // The stashes are as they were: the rows stay, and only the diff, which may compare with a
      // local file that changed, is read again.
      enableActions();
      showFile(selectedPath);
      return;
    }
    listed = read;
    drawRows(read);
    select(read.entries.find((stash) => stash.hash === selected?.hash) ?? read.entries[0] ?? null);
  }

  /**
   * Marks the view as holding no stash to show, as when there are none or they could not be read: the list then takes the room
   * with what it says, and the files and the diff, which there are none of, give way to it.
   */
  function markEmpty(empty: boolean): void {
    view.toggleAttribute("data-empty", empty);
  }

  /** What the list says in place of stashes: `text`, and under it `hint`, if given, on what to do. */
  function emptyNote(text: string, hint?: string): HTMLElement {
    const content = document.createElement("div");
    content.className = "stashes-empty";
    const said = document.createElement("p");
    said.className = "stashes-empty-text";
    said.textContent = text;
    content.append(said);
    if (hint !== undefined) {
      const more = document.createElement("p");
      more.className = "hint";
      more.textContent = hint;
      content.append(more);
    }
    return content;
  }

  /** The stash actions are there only when the Repository can stash and has something to act on. */
  function enableActions(): void {
    const available = listed !== null && listed.unavailable === null;
    newButton.disabled = !available;
    unstashButton.disabled = !available || selected === null;
    dropButton.disabled = !available || selected === null;
    clearButton.disabled = !available || (listed?.entries.length ?? 0) === 0;
    // With no stash there is nothing to compare.
    againstSelect.disabled = !available || (listed?.entries.length ?? 0) === 0;
    // Where the Repository cannot stash, the tooltip says why; otherwise it says the name of the action.
    const reason = listed?.unavailable ?? null;
    const why = reason === null ? null : t(STASH_UNAVAILABLE_LABELS[reason]);
    renameAction(newButton, t("stashOpen"), why ?? t("stashOpen"));
    renameAction(
      unstashButton,
      t("stashesUnstash"),
      why ?? (selected === null ? t("stashesUnstash") : t("stashesUnstashSelected", { name: selected.name })),
    );
    renameAction(
      dropButton,
      t("stashesDrop"),
      why ?? (selected === null ? t("stashesDrop") : t("stashesDropSelected", { name: selected.name })),
    );
    renameAction(clearButton, t("stashesClearAction"), why ?? t("stashesClearAction"));
  }

  function drawRows(read: Stashes): void {
    const rows = read.entries.map((stash, index) => {
      const row = document.createElement("div");
      row.className = "stashes-row list-row";
      row.dataset.testid = "stashes-row";
      row.dataset.index = String(index);
      row.setAttribute("role", "option");
      row.append(
        cell("stash-name", stash.name, stash.hash),
        cell("stash-subject", stash.message),
        cell("stash-date", dates.format(new Date(stash.createdAt * 1000))),
      );
      row.addEventListener("click", () => {
        select(stash);
        list.focus();
      });
      return row;
    });
    list.replaceChildren(...rows);
  }

  function onKey(event: KeyboardEvent): void {
    const entries = listed?.entries ?? [];
    if (entries.length === 0) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      unstash();
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      void drop();
      return;
    }
    const to = stepSelection(selected === null ? -1 : entries.indexOf(selected), event.key, entries.length);
    if (to !== null) {
      event.preventDefault();
      select(entries[to] ?? null);
    }
  }

  /** Selects `stash`, listing the files it holds and showing the diff of the file selected in it. */
  function select(stash: Stash | null): void {
    if (stash?.hash !== selected?.hash) {
      selectedPath = null;
    }
    selected = stash;
    const thisSelection = ++latestSelection;
    const index = stash === null || listed === null ? -1 : listed.entries.indexOf(stash);
    const rows = [...list.children] as HTMLElement[];
    const isShown = (row: HTMLElement): boolean => row.dataset.index === String(index);
    showPlates(rows, isShown);
    for (const row of rows) {
      const isSelected = isShown(row);
      row.setAttribute("aria-selected", String(isSelected));
      if (isSelected) {
        row.scrollIntoView({ block: "nearest" });
      }
    }
    // The files are drawn again: the focus goes back to them once they are, if it was on them.
    const filesHadFocus = files.contains(document.activeElement);
    if (filesHadFocus) {
      list.focus();
    }
    files.replaceChildren();
    showFile(null);
    enableActions();
    if (stash !== null && repository !== null) {
      void listFiles(repository, stash, thisSelection, filesHadFocus);
    }
  }

  async function listFiles(shown: Repository, stash: Stash, thisSelection: number, focus: boolean): Promise<void> {
    let group: ChangeGroup;
    try {
      group = await stashFiles(shown, stash.hash);
    } catch (error) {
      if (thisSelection === latestSelection) {
        files.replaceChildren(host.errorView(error));
      }
      return;
    }
    if (thisSelection !== latestSelection) {
      return;
    }
    const { view: drawn, paths } = filesView(group);
    files.replaceChildren(drawn);
    // The file shown first is the one shown before, else the top row.
    showFile(paths.find((path) => path === selectedPath) ?? paths[0] ?? null);
    if (focus && document.activeElement === list) {
      drawn.focus();
    }
  }

  /**
   * The files of the stash, each with its status in words, as a list to choose from: a click or the arrow keys show a file's
   * diff.
   */
  function filesView(group: ChangeGroup): { view: HTMLElement; paths: string[] } {
    if (group.changes.length === 0) {
      return { view: note(t("stashesNoFiles")), paths: [] };
    }
    const listedFiles = document.createElement("ul");
    listedFiles.className = "stashes-files-list";
    listedFiles.setAttribute("role", "listbox");
    listedFiles.setAttribute("aria-labelledby", filesTitle.id);
    listedFiles.tabIndex = 0;
    const paths: string[] = [];
    const add = (nodes: ChangeNode[]): void => {
      for (const node of nodes) {
        if (node.kind === "folder") {
          add(node.children);
          continue;
        }
        paths.push(node.path);
        const item = document.createElement("li");
        item.className = "change stash-file list-row";
        item.dataset.status = node.status;
        item.dataset.testid = "stashes-file";
        item.dataset.path = node.path;
        item.setAttribute("role", "option");
        const status = document.createElement("span");
        status.className = "change-status";
        status.textContent = t(STATUS_LABELS[node.status]);
        const shown = node.originalPath === null ? node.path : t("logRenamedFrom", { path: node.path, from: node.originalPath });
        item.append(cell("change-path", shown), status);
        item.addEventListener("click", () => {
          showFile(node.path, true);
          listedFiles.focus();
        });
        listedFiles.append(item);
      }
    };
    add(group.nodes);
    listedFiles.addEventListener("keydown", (event) => {
      const to = stepSelection(selectedPath === null ? -1 : paths.indexOf(selectedPath), event.key, paths.length);
      if (to !== null) {
        event.preventDefault();
        showFile(paths[to] ?? null, true);
      }
    });
    return { view: listedFiles, paths };
  }

  /** Shows the diff of the file at `path` in the selected stash, or nothing. */
  function showFile(path: string | null, reveal = false): void {
    selectedPath = path;
    const thisFile = ++latestFile;
    const items = [...files.querySelectorAll<HTMLElement>("[data-testid=stashes-file]")];
    const isShown = (item: HTMLElement): boolean => item.dataset.path === path;
    showPlates(items, isShown);
    for (const item of items) {
      const isSelected = isShown(item);
      item.setAttribute("aria-selected", String(isSelected));
      // Only a choice of the user scrolls the list to the file, never a read of the stashes again.
      if (isSelected && reveal) {
        item.scrollIntoView({ block: "nearest" });
      }
    }
    merge?.destroy();
    merge = null;
    preview.replaceChildren();
    previewTitle.textContent = t("stashesPreview");
    if (path !== null && selected !== null && repository !== null) {
      void showDiff(repository, selected, path, thisFile);
    }
  }

  async function showDiff(shown: Repository, stash: Stash, path: string, thisFile: number): Promise<void> {
    try {
      const diff = await stashFileDiff(shown, stash.hash, path);
      if (thisFile !== latestFile) {
        return;
      }
      previewTitle.textContent = t(diff.against === "local" ? "stashesPreviewAgainstLocal" : "stashesPreviewAgainstParent", { path });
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

  async function changeAgainst(): Promise<void> {
    const against = againstSelect.value as StashDiffBase;
    try {
      await setStashDiffAgainst(against);
      showFile(selectedPath);
    } catch (error) {
      message.replaceChildren(host.errorView(error));
    }
  }

  /** Opens the unstash dialog on the selected stash. */
  function unstash(): void {
    if (selected !== null && repository !== null && !unstashButton.disabled) {
      host.unstash(repository, selected);
    }
  }

  /** Drops the selected stash, once the user confirmed it. */
  async function drop(): Promise<void> {
    const stash = selected;
    const shown = repository;
    if (stash === null || shown === null || dropButton.disabled) {
      return;
    }
    const sure = await ask(view, dropStashQuestion(stash), () => list);
    if (!sure || repository !== shown) {
      return;
    }
    await act(() => dropStash(shown, stash.hash));
  }

  /** Drops every stash the tab shows, once the user confirmed it. */
  async function clear(): Promise<void> {
    const shown = repository;
    const seen = listed?.entries ?? [];
    if (shown === null || seen.length === 0 || clearButton.disabled) {
      return;
    }
    const one = seen.length === 1;
    const sure = await ask(
      view,
      {
        about: "clearStashes",
        title: one ? t("stashesClearTitleOne") : t("stashesClearTitle", { count: String(seen.length) }),
        explanation: t(one ? "stashesClearExplanationOne" : "stashesClearExplanation"),
        items: seen.map(({ name, message }) => ({ text: t("stashesClearItem", { name, message }), paths: [] })),
        action: t("stashesClear"),
        loses: true,
      },
      () => list,
    );
    if (!sure || repository !== shown) {
      return;
    }
    await act(() => clearStashes(shown, seen.map((stash) => stash.hash)));
  }

  /** Runs `change`, a drop or a clear, and reads the stashes again, whatever came of it. */
  async function act(change: () => Promise<Stashes>): Promise<void> {
    const acted = repository;
    if (acted === null) {
      return;
    }
    dropButton.disabled = true;
    clearButton.disabled = true;
    let failure: { error: unknown } | null = null;
    try {
      await change();
    } catch (error) {
      failure = { error };
    }
    host.whenOpen(() => {
      host.readAgain(acted, () =>
        void read().then(() => {
          if (failure !== null) {
            message.replaceChildren(host.errorView(failure.error));
          }
        }),
      );
    });
  }

  return { open, refreshIfShown, close };
}
