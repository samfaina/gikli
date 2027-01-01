// The stashes tab: the stashes of a Repository, newest first, as a tree in which the selected one holds its files, and beside it
// the diff of the selected file against the local version or the parent commit, under the name of the stash. From there the user
// brings a stash back through the unstash dialog, and drops one stash or clears them all, after confirming. The core reads and
// changes all of it; this draws it.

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
import { createDiffPreview, type SideLabels } from "./diff-view";
import { tokenMs, type Elements } from "./dom";
import { emptyState, plainFact } from "./empty-state";
import { stashesEmpty } from "./empty-states";
import type { ClosingTab, TabLifecycle } from "./tab-lifecycle";
import { changedFile, fillFileRow, pathView } from "./file-row";
import { headerAction, renameAction } from "./header-actions";
import { keepPane, keptPanes } from "./kept-panes";
import { note } from "./log-details";
import { showPlates } from "./row-plate";
import { isBackEscape } from "./back";
import { ask, type Question } from "./question-dialog";
import { STASH_UNAVAILABLE_LABELS } from "./stash-dialog";
import { treeKey } from "./list-step";
import { createChoices, readingLeft, roomForFiles, type Answer } from "./stashes-tree";
import { makeSelect } from "./select";
import { createSidePane } from "./side-pane";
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
  /** Opens the unstash dialog on `stash` of `repository`, which gives the focus to what `returnTo` finds once the stash's row is gone. */
  unstash(repository: Repository, stash: Stash, returnTo: () => HTMLElement): void;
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

function formatDate(stash: Stash): string {
  return dates.format(new Date(stash.createdAt * 1000));
}

/** A `span` of the class `className` that shows `text`. */
function textSpan(className: string, text: string): HTMLSpanElement {
  const made = document.createElement("span");
  made.className = className;
  made.textContent = text;
  return made;
}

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
  const listMessage = element<HTMLElement>("stashes-list-message");
  const list = element<HTMLElement>("stashes-list");
  const head = element<HTMLElement>("stashes-stash-head");
  const headTitle = element<HTMLElement>("stashes-stash-title");
  const headName = element<HTMLElement>("stashes-stash-name");
  const headBranch = element<HTMLElement>("stashes-stash-branch");
  const headDate = element<HTMLElement>("stashes-stash-date");
  const compared = element<HTMLElement>("stashes-compared");
  const pathLine = element<HTMLElement>("stashes-preview-title");
  const olderSide = element<HTMLElement>("stashes-side-older");
  const newerSide = element<HTMLElement>("stashes-side-newer");
  const preview = element<HTMLElement>("stashes-preview");
  const sideLabels: SideLabels = { older: olderSide.id, newer: newerSide.id };
  const paneButton = element<HTMLButtonElement>("stashes-pane");
  const listPane = createSidePane(element("stashes-list-card"), paneButton, "panel-left", t("stashesPane"));

  let repository: Repository | null = null;
  let listed: Stashes | null = null;
  let selected: Stash | null = null;
  let selectedPath: string | null = null;
  /** The row of each stash, and what holds it with its files, in the order of the stashes. */
  let rows: HTMLElement[] = [];
  let nodes: HTMLElement[] = [];
  /** The files of the stash selected, under its row, once they are read; and their paths, in the order of their rows. */
  let openFiles: HTMLElement | null = null;
  let paths: string[] = [];
  /** Whether the files of the stash selected could not be read, so that choosing it again reads them. */
  let filesFailed = false;
  /** The stash clicked, and where it was on screen, which it keeps once the files above it close and its own come. */
  let held: { node: HTMLElement; top: number; scrolled: number } | null = null;
  let merge: MergeView | null = null;
  /** The hash of the stash the keys chose last, whose files come into view once read; `null` after a click. */
  let walkedTo: string | null = null;
  /** When the words that say it is reading were put in the diff, as `performance.now` counts. */
  let readingSince = 0;
  /** Tell the answer to the latest read from one that a later one overtook. */
  let latestRead = 0;
  const choices = createChoices();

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
  list.setAttribute("aria-label", t("stashesTitle"));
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
  // Escape closes the view from the tree. It is heard on the window, after the tooltips, so that one that hides the tooltip of a
  // row does no more (see back.ts), and only while the tree has the focus.
  const onEscape = (event: KeyboardEvent): void => {
    if (list.contains(event.target as Node) && isBackEscape(event)) {
      event.preventDefault();
      close();
    }
  };
  list.addEventListener("focusin", () => window.addEventListener("keydown", onEscape));
  list.addEventListener("focusout", () => window.removeEventListener("keydown", onEscape));
  // A row takes the focus as the keys or a click choose it. The pointer going down on one does not give it the focus, which would
  // put it on a stash that Enter and Delete do not act on.
  list.addEventListener("mousedown", (event) => {
    if ((event.target as Element).closest(".list-row") !== null) {
      event.preventDefault();
    }
  });
  // A click off the rows gives the list the focus, which goes back to where it was in the tree, or to the stash selected.
  list.addEventListener("focus", (event) => {
    if (rows.length === 0) {
      return;
    }
    const from = event.relatedTarget;
    const back = from instanceof HTMLElement && list.contains(from) ? from : focusTarget();
    back.focus({ preventScroll: true });
  });
  paneButton.addEventListener("click", () => {
    const shown = !keptPanes().stashes;
    void keepPane("stashes", shown).catch((error) => message.replaceChildren(host.errorView(error)));
    drawPane(true);
  });
  // As it comes back into view it draws what was kept meanwhile, as in another Project tab.
  new ResizeObserver(([entry]) => {
    if ((entry?.contentRect.width ?? 0) > 0) {
      drawPane(false);
    }
  }).observe(view);
  drawPane(false);
  // What the title cuts past its three lines is in its tooltip.
  new ResizeObserver(titleCutHead).observe(headTitle);

  function open(toShow: Repository): void {
    if (repository?.root !== toShow.root) {
      // The rows and the head of another Repository would stay until these are read.
      listed = null;
      selectedPath = null;
      drawRows([]);
      select(null);
    }
    repository = toShow;
    title.textContent = t("stashesTitle");
    if (view.hidden) {
      view.hidden = false;
      host.opened();
    }
    drawPane(false);
    void settings().then((current) => {
      againstSelect.value = current.stashDiffAgainst;
      nameSides(current.stashDiffAgainst);
    });
    nameSides();
    void read();
    focusTarget().focus({ preventScroll: true });
    reveal();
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
    drawRows([]);
    select(null);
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
        const focused = focusedRow();
        listed = null;
        message.replaceChildren();
        listMessage.replaceChildren(host.errorView(error));
        drawRows([]);
        markEmpty(true);
        select(null, focused);
      }
      return;
    }
    if (thisRead !== latestRead) {
      return;
    }
    const same = listed !== null && listed.unavailable === read.unavailable && sameStashes(listed.entries, read.entries);
    const empty = read.unavailable !== null || read.entries.length === 0;
    message.replaceChildren();
    listMessage.replaceChildren(...(empty ? [emptyState(stashesEmpty(read.unavailable), "full")] : []));
    markEmpty(empty);
    if (same && selected !== null) {
      // The stashes are as they were: the rows stay, and only the diff, which may compare with a
      // local file that changed, is read again. Files that could not be read are asked for again.
      enableActions();
      if (filesFailed) {
        select(selected, focusedRow());
      } else if (openFiles !== null) {
        showFile(selectedPath);
      }
      return;
    }
    const focused = focusedRow();
    listed = read;
    drawRows(read.entries);
    select(read.entries.find((stash) => stash.hash === selected?.hash) ?? read.entries[0] ?? null, focused);
    reveal();
  }

  /**
   * Marks the view as holding no stash to show, as when there are none or they could not be read: the card of the stashes then
   * takes the room with what it says, and that of the diff, which there is none of, gives way to it.
   */
  function markEmpty(empty: boolean): void {
    view.toggleAttribute("data-empty", empty);
    drawPane(false);
  }

  /**
   * Draws the card of the stashes as the user keeps it, always beside the diff. With no stash to show it takes the room of the
   * view, so it shows and its button waits.
   */
  function drawPane(animate: boolean): void {
    const empty = view.hasAttribute("data-empty");
    paneButton.disabled = empty;
    listPane.draw({ shown: empty || keptPanes().stashes, floating: false }, animate);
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

  /** Draws the rows of `entries`, with no stash open. */
  function drawRows(entries: Stash[]): void {
    rows = entries.map(stashRow);
    nodes = rows.map((row) => {
      // The row, and the files under it once the stash is selected: the row stays at the top while they scroll.
      const node = document.createElement("div");
      node.className = "stash-node";
      node.setAttribute("role", "none");
      node.append(row);
      return node;
    });
    held = null;
    list.replaceChildren(...nodes);
    // With rows, they take the focus: the list is no stop of the Tab key, and only a click off them gives it the focus.
    list.tabIndex = rows.length === 0 ? 0 : -1;
  }

  /** The row of `stash`: its message, and under it its name, its branch and its date. */
  function stashRow(stash: Stash, index: number): HTMLElement {
    const row = document.createElement("div");
    row.className = "stashes-row list-row";
    row.dataset.testid = "stashes-row";
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-level", "1");
    row.tabIndex = -1;
    row.title = stash.message;
    // The keys walk the rows with no tooltip over the next one: the head of the diff says the message whole.
    row.dataset.tooltipFocus = "tab";
    const subject = textSpan("stash-subject", stash.subject);
    // Each Project tab has its own view: the ids come from that of the list, which the tab made its own (see dom.ts).
    subject.id = `${list.id}-subject-${index}`;
    const about = textSpan("stash-about", "");
    about.id = `${list.id}-about-${index}`;
    // By its own words alone: the files it owns would add the name of their group to its own.
    row.setAttribute("aria-labelledby", `${subject.id} ${about.id}`);
    about.append(textSpan("stash-name", stash.name));
    if (stash.branch !== null) {
      about.append(textSpan("stash-branch", stash.branch));
    }
    about.append(textSpan("stash-date", formatDate(stash)));
    row.append(subject, about);
    row.addEventListener("click", () => click(index));
    return row;
  }

  /** What has the focus in the tree: the row of a stash, or the list itself, one of the files, or nothing of it. */
  function focusedRow(): "stash" | "file" | null {
    if (openFiles?.contains(document.activeElement) === true) {
      return "file";
    }
    return list.contains(document.activeElement) ? "stash" : null;
  }

  function selectedIndex(): number {
    return listed?.entries.findIndex((stash) => stash.hash === selected?.hash) ?? -1;
  }

  /** The row of the stash selected, or the list while it has none: where the focus goes in the tree. */
  function focusTarget(): HTMLElement {
    return rows[selectedIndex()] ?? list;
  }

  /** Where the focus goes back to once a dialog closes: the tree, or the button of its card while it is put away. */
  function returnTarget(): HTMLElement {
    return listPane.standIn() ?? focusTarget();
  }

  /** Scrolls the list to the row of the stash selected, when it is out of view. */
  function reveal(): void {
    const index = selectedIndex();
    const row = rows[index];
    const node = nodes[index];
    if (row === undefined || node === undefined) {
      return;
    }
    const box = list.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom) {
      // By where the row is in the list: one that stays at the top of its files is not where it belongs.
      const top = node.getBoundingClientRect().top;
      list.scrollTop += top < box.top ? top - box.top : top + at.height - box.bottom;
    }
  }

  /** A click chooses the stash, which stays under the pointer as far as the list can scroll, whatever closes above it. */
  function click(index: number): void {
    const node = nodes[index];
    if (node === undefined) {
      return;
    }
    const top = node.getBoundingClientRect().top;
    walkedTo = null;
    choose(index);
    held = { node, top, scrolled: list.scrollTop };
    hold();
    rows[index]?.focus({ preventScroll: true });
  }

  /** Puts the stash clicked back where it was on screen, unless the user scrolled the list since. */
  function hold(): void {
    if (held !== null && held.scrolled === list.scrollTop) {
      list.scrollTop += held.node.getBoundingClientRect().top - held.top;
      held.scrolled = list.scrollTop;
    }
  }

  /** Selects the stash at `index`, when it is another one, or its files could not be read. */
  function choose(index: number): void {
    const stash = listed?.entries[index];
    if (stash !== undefined && (stash.hash !== selected?.hash || filesFailed)) {
      select(stash);
    }
  }

  function onKey(event: KeyboardEvent): void {
    const entries = listed?.entries ?? [];
    if (entries.length === 0) {
      return;
    }
    const move = treeKey(event.key, {
      on: focusedRow() === "file" ? "file" : "stash",
      stash: selectedIndex(),
      stashes: entries.length,
      file: selectedPath === null ? -1 : paths.indexOf(selectedPath),
      files: paths.length,
    });
    if (move === null) {
      return;
    }
    event.preventDefault();
    held = null;
    walkedTo = null;
    if (move === "unstash") {
      unstash();
    } else if (move === "drop") {
      void drop();
    } else if ("file" in move) {
      showFile(paths[move.file] ?? null, true);
      focusFile();
    } else {
      walkedTo = entries[move.stash]?.hash ?? null;
      choose(move.stash);
      focusTarget().focus({ preventScroll: true });
      reveal();
      // With too little height for its cards the view scrolls too. A read does not move it: the user may be at the diff.
      focusTarget().scrollIntoView({ block: "nearest" });
    }
  }

  /**
   * Selects `stash`: the head over the diff names it at once, the files of the one before close, and its own are read. With
   * `focused`, the focus was in the tree, maybe on rows drawn again since, and goes back there.
   */
  function select(stash: Stash | null, focused: "stash" | "file" | null = null): void {
    // The files of a stash never change: those open stay, with no read, when its row is drawn again.
    const kept = stash !== null && stash.hash === selected?.hash ? openFiles : null;
    const keptPaths = paths;
    if (stash?.hash !== selected?.hash) {
      selectedPath = null;
    }
    selected = stash;
    const counts = choices.stash();
    openFiles?.remove();
    openFiles = null;
    paths = [];
    filesFailed = false;
    const index = selectedIndex();
    rows.forEach((row, at) => {
      const isSelected = at === index;
      // The open stash has the plate of the selected rows; the lead is the file whose diff shows.
      showPlates(
        [row],
        () => isSelected,
        () => false,
      );
      row.setAttribute("aria-selected", String(isSelected));
      row.setAttribute("aria-expanded", String(isSelected));
      row.removeAttribute("aria-owns");
      row.tabIndex = isSelected ? 0 : -1;
      nodes[at]!.toggleAttribute("data-open", isSelected);
    });
    if (focused !== null && kept === null) {
      focusTarget().focus({ preventScroll: true });
    }
    drawHead(stash);
    enableActions();
    if (stash === null || repository === null) {
      showNothing();
      return;
    }
    // The path and the sides keep their place while the files of the stash and then its diff are read.
    compared.hidden = false;
    if (kept !== null) {
      openUnder(index, kept, keptPaths);
      // The diff may compare with a local file that changed.
      showFile(selectedPath);
      if (focused !== null) {
        // With no scroll: the user may have scrolled away from it.
        const file = focused === "file" ? fileRows().find((item) => item.dataset.path === selectedPath) : undefined;
        (file ?? focusTarget()).focus({ preventScroll: true });
      }
      return;
    }
    drawPath(null);
    // A diff that could not be read left them empty.
    nameSides();
    showReading();
    void listFiles(repository, stash, counts, focused === "file");
  }

  function drawHead(stash: Stash | null): void {
    head.hidden = stash === null;
    headTitle.textContent = stash?.subject ?? "";
    headName.textContent = stash?.name ?? "";
    headName.title = stash?.hash ?? "";
    headBranch.textContent = stash?.branch ?? "";
    headBranch.hidden = stash === null || stash.branch === null;
    headDate.textContent = stash === null ? "" : formatDate(stash);
    titleCutHead();
  }

  /** Gives the title of the head its tooltip while it is cut. */
  function titleCutHead(): void {
    if (headTitle.scrollHeight > headTitle.clientHeight) {
      headTitle.title = headTitle.textContent ?? "";
    } else {
      headTitle.removeAttribute("title");
    }
  }

  /** Opens `files`, those of the stash at `index`, under its row, which owns them. */
  function openUnder(index: number, files: HTMLElement, found: string[]): void {
    openFiles = files;
    paths = found;
    nodes[index]?.append(files);
    rows[index]?.setAttribute("aria-owns", files.id);
  }

  async function listFiles(shown: Repository, stash: Stash, counts: Answer, focus: boolean): Promise<void> {
    let group: ChangeGroup;
    try {
      group = await stashFiles(shown, stash.hash);
    } catch (error) {
      await waitForReading();
      if (counts()) {
        filesFailed = true;
        showNothing(host.errorView(error));
      }
      return;
    }
    if (!counts()) {
      return;
    }
    const index = selectedIndex();
    const row = rows[index];
    const node = nodes[index];
    if (row === undefined || node === undefined) {
      return;
    }
    if (group.changes.length === 0) {
      await waitForReading();
      if (counts()) {
        showNothing(plainFact("stashesNoFiles"));
      }
      return;
    }
    const drawn = filesView(group);
    openUnder(index, drawn.view, drawn.paths);
    hold();
    if (walkedTo === stash.hash) {
      walkedTo = null;
      list.scrollTop += roomForFiles(node.getBoundingClientRect(), list.getBoundingClientRect());
    }
    // The file shown first is the one shown before, else the top row.
    showFile(paths.find((path) => path === selectedPath) ?? paths[0] ?? null);
    if (focus && document.activeElement === row) {
      focusFile();
    }
  }

  /** The files of the stash, each with its status and a station on its line: a click or the arrow keys show a file's diff. */
  function filesView(group: ChangeGroup): { view: HTMLElement; paths: string[] } {
    const listedFiles = document.createElement("ul");
    listedFiles.id = `${list.id}-open-files`;
    listedFiles.className = "stash-files";
    listedFiles.dataset.testid = "stashes-files";
    listedFiles.setAttribute("role", "group");
    listedFiles.setAttribute("aria-label", t("stashesFiles"));
    const found: string[] = [];
    const add = (changes: ChangeNode[]): void => {
      for (const node of changes) {
        if (node.kind === "folder") {
          add(node.children);
          continue;
        }
        found.push(node.path);
        const item = document.createElement("li");
        item.className = "stash-file list-row";
        item.dataset.testid = "stashes-file";
        item.setAttribute("role", "treeitem");
        item.setAttribute("aria-level", "2");
        item.tabIndex = -1;
        const station = textSpan("change-station", "");
        station.setAttribute("aria-hidden", "true");
        item.append(station);
        fillFileRow(item, changedFile(node));
        item.addEventListener("click", () => {
          held = null;
          showFile(node.path, true);
          focusFile();
        });
        listedFiles.append(item);
      }
    };
    add(group.nodes);
    return { view: listedFiles, paths: found };
  }

  function fileRows(): HTMLElement[] {
    return openFiles === null ? [] : ([...openFiles.children] as HTMLElement[]);
  }

  /** Puts the focus on the file selected, which comes into view under the row of its stash. */
  function focusFile(): void {
    const item = fileRows().find((row) => row.dataset.path === selectedPath);
    item?.focus({ preventScroll: true });
    item?.scrollIntoView({ block: "nearest" });
  }

  /** Shows the diff of the file at `path` in the selected stash, which the user chose when `chosen`. */
  function showFile(path: string | null, chosen = false): void {
    // Choosing the file whose diff shows, as with Up on the first one, does not read it again.
    if (chosen && path === selectedPath && merge !== null) {
      return;
    }
    selectedPath = path;
    const counts = choices.file();
    const items = fileRows();
    const isShown = (item: HTMLElement): boolean => item.dataset.path === path;
    showPlates(items, isShown);
    for (const item of items) {
      const isSelected = isShown(item);
      item.setAttribute("aria-selected", String(isSelected));
      item.tabIndex = isSelected ? 0 : -1;
    }
    drawPath(path);
    nameSides();
    showReading();
    if (path !== null && selected !== null && repository !== null) {
      void showDiff(repository, selected, path, counts);
    }
  }

  /** The path of the file over its diff: its folders cut first and from their start when it does not fit, whole in the tooltip. */
  function drawPath(path: string | null): void {
    if (path === null) {
      pathLine.replaceChildren();
      pathLine.removeAttribute("title");
      delete pathLine.dataset.tooltipPath;
      return;
    }
    pathLine.replaceChildren(pathView(path, "", false));
    pathLine.dataset.tooltipPath = path;
    pathLine.title = path;
  }

  /** Names each side of the diff, as `against` tells them. */
  function nameSides(against = againstSelect.value as StashDiffBase): void {
    olderSide.textContent = t(against === "local" ? "stashesSideStash" : "stashesAgainstParent");
    newerSide.textContent = t(against === "local" ? "stashesAgainstLocal" : "stashesSideStash");
  }

  /** Puts `shown` in the place of the diff. */
  function showInPreview(...shown: HTMLElement[]): void {
    merge?.destroy();
    merge = null;
    preview.replaceChildren(...shown);
  }

  /** There is no diff to show, for what `why` says, if anything: no file to name, and no sides. */
  function showNothing(why?: HTMLElement): void {
    compared.hidden = true;
    drawPath(null);
    showInPreview(...(why === undefined ? [] : [why]));
  }

  /** Empties the diff, which says it is reading once that takes long enough to tell (styles.css). */
  function showReading(): void {
    // Words already on their way are left, so that their delay counts from the first choice.
    if (preview.querySelector(".stash-reading") !== null) {
      return;
    }
    const reading = document.createElement("p");
    reading.className = "stash-reading";
    reading.textContent = t("stashesReading");
    showInPreview(reading);
    readingSince = performance.now();
  }

  /** Waits for the words that say it is reading, if they show, to have stayed their least time. */
  async function waitForReading(): Promise<void> {
    if (preview.querySelector(".stash-reading") === null) {
      return;
    }
    const left = readingLeft(performance.now() - readingSince, {
      reveal: tokenMs("--delay-progress-reveal"),
      hold: tokenMs("--duration-progress-min"),
    });
    if (left > 0) {
      await new Promise((done) => window.setTimeout(done, left));
    }
  }

  async function showDiff(shown: Repository, stash: Stash, path: string, counts: Answer): Promise<void> {
    try {
      const diff = await stashFileDiff(shown, stash.hash, path);
      await waitForReading();
      if (!counts()) {
        return;
      }
      nameSides(diff.against);
      if (diff.content.kind === "binary") {
        showInPreview(note(t("diffBinaryFile")));
      } else if (diff.content.kind === "folder") {
        showInPreview(note(t("diffFolder")));
      } else {
        showInPreview();
        merge = createDiffPreview(preview, diff.content, sideLabels);
      }
    } catch (error) {
      await waitForReading();
      if (counts()) {
        // As in the diff of Changes, a diff that could not be read has no sides to name; their room stays.
        olderSide.textContent = "";
        newerSide.textContent = "";
        showInPreview(host.errorView(error));
      }
    }
  }

  async function changeAgainst(): Promise<void> {
    const against = againstSelect.value as StashDiffBase;
    try {
      await setStashDiffAgainst(against);
      if (openFiles !== null) {
        showFile(selectedPath);
      }
    } catch (error) {
      message.replaceChildren(host.errorView(error));
    }
  }

  /** Opens the unstash dialog on the selected stash. */
  function unstash(): void {
    if (selected !== null && repository !== null && !unstashButton.disabled) {
      host.unstash(repository, selected, returnTarget);
    }
  }

  /** Drops the selected stash, once the user confirmed it. */
  async function drop(): Promise<void> {
    const stash = selected;
    const shown = repository;
    if (stash === null || shown === null || dropButton.disabled) {
      return;
    }
    const sure = await ask(view, dropStashQuestion(stash), returnTarget);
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
      returnTarget,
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
