// The Branches pane of the log, under the header that holds its actions: a search and the toggle Group by directory, then All
// branches and the local and remote branches as a tree, and beside the title of the log the mark of the branch picked. The core
// lists, groups and searches the branches; this draws them, reads them and takes the keys. Where the keys go, which row is in
// focus and which answers count is decided in `branches-pane-list.ts`. What picking a branch does is the log's.

import { listKey } from "./branch-selector-list";
import { branchGroup, branchList, sameLabel, type BranchActions } from "./branch-tree";
import {
  createPaneReads,
  elementId,
  escapeEmpties,
  focusInSearch,
  NO_FOCUS,
  searchKey,
  tabStopRow,
  treeKey,
  type PaneAnswer,
  type PaneRow,
  type SearchFocus,
} from "./branches-pane-list";
import { createClosedDirectories, createPaneDirectories } from "./closed-directories";
import {
  branches as readBranches,
  setGroupBranchesByDirectory,
  settings,
  type BranchNode,
  type Branches,
  type RefLabel,
  type Repository,
  type Settings,
} from "./core";
import type { Elements } from "./dom";
import { emptyState } from "./empty-state";
import { paneEmpty } from "./empty-states";
import { pathView } from "./file-row";
import { toggleAction } from "./header-actions";
import { icon, iconButton } from "./icons";
import { stepOption } from "./list-step";
import { showPlates } from "./row-plate";
import { t } from "./strings";

/** What the pane needs from the log around it. */
export interface BranchesPaneHost {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The branch the log is filtered by, or null while it lists every branch. */
  chosen(): RefLabel | null;
  /** The user picked `branch`, or every branch for null. */
  pick(branch: RefLabel | null): void;
  /** The user asked for the latest commit of `branch`. */
  goTo(branch: RefLabel): void;
  /** Reads the branches again with {@link BranchesPane.read}, as once how they are grouped changed. */
  readAgain(): Promise<void>;
  /** Says why the grouping could not be saved. */
  failed(error: unknown): void;
  /** Where the focus goes in place of the pane while it takes none, as put away, or null while it takes it. */
  standIn(): HTMLElement | null;
}

/** What the pane lists, with what HEAD is on. */
export type PaneBranches = Pick<Branches, "current" | "local" | "remote">;

export interface BranchesPane {
  /** The log opens on `repository`, with nothing listed until it is read. */
  open(repository: Repository): void;
  /** The views show the Repository at `root` now, or none: another than the one searched empties the search. */
  follow(root: string | null): void;
  close(): void;
  /**
   * Reads every branch, and those the search finds, and resolves to what it read of them all, or why it could not: null when a
   * later read overtook it. It draws nothing of the whole list: {@link draw} does, once the log knows what it says.
   */
  read(): Promise<PaneAnswer<PaneBranches> | null>;
  /** Draws the list and the mark of the branch picked. */
  draw(): void;
  /** Whether the whole list, once read, has no `branch`: one that the search only leaves out is still there. */
  isGone(branch: RefLabel): boolean;
  /** Reads the branches again as they are grouped now, the branch picked staying in view. */
  regroup(): Promise<void>;
}

/** How long the user stops typing before the branches are searched, in milliseconds. */
const SEARCH_DELAY = 150;

/** What tells All branches from the other rows. */
const ALL_ROW = "all";

export function createBranchesPane(element: Elements, host: BranchesPaneHost): BranchesPane {
  const pane = element<HTMLElement>("log-branches");
  const searchLine = element<HTMLElement>("log-branches-search-line");
  const searchInput = element<HTMLInputElement>("log-branches-search");
  const groupButton = element<HTMLButtonElement>("log-branches-group");
  const scroller = element<HTMLElement>("log-branches-list");
  const tree = element<HTMLElement>("log-branches-tree");
  const note = element<HTMLElement>("log-branches-note");
  const found = element<HTMLElement>("log-branches-found");
  const mark = element<HTMLElement>("log-filter-mark");
  const filterPill = element<HTMLElement>("log-filter");
  const filterName = element<HTMLElement>("log-filter-name");
  const clearFilter = element<HTMLButtonElement>("log-filter-clear");

  let repository: Repository | null = null;
  /** The root of the Repository whose branches the search was typed for. */
  let searchedRoot: string | null = null;
  const reads = createPaneReads<PaneBranches>();
  const directories = createPaneDirectories(createClosedDirectories());
  /** The row in focus of the search. */
  let searchFocus: SearchFocus = NO_FOCUS;
  /** The row the focus of the list was on, while the list has it. */
  let listFocus: string | null = null;
  let searchTimer: number | undefined;
  /** Where the list was scrolled to before a search, which it goes back to. */
  let scrollBeforeSearch = 0;
  /** The text was just typed: what it finds shows its first match. */
  let showFirstMatch = false;
  /** Whether the branches are grouped by directory, as the setting was last read. */
  let grouped = true;
  let saving = false;
  /** While the list is drawn again, the focus it loses is not one the user moved. */
  let drawing = false;
  /** What the note says, so that it is said again only as it changes. */
  let noted: string | PaneAnswer<PaneBranches> = "";

  searchInput.placeholder = t("logSearchBranches");
  searchInput.setAttribute("aria-label", t("logSearchBranches"));
  element<HTMLElement>("log-branches-search-field").prepend(icon("search"));
  tree.setAttribute("aria-label", t("logBranchesTitle"));
  const showGrouped = toggleAction(groupButton, "folder-tree", t("branchesGroupByDirectory"), grouped);
  iconButton(clearFilter, "x", t("logShowAllBranches"));
  filterPill.prepend(icon("funnel"));

  clearFilter.addEventListener("click", () => {
    host.pick(null);
    // The mark goes, and the button with it.
    (host.standIn() ?? searchInput).focus({ preventScroll: true });
  });
  groupButton.addEventListener("click", () => void changeGrouping());
  searchInput.addEventListener("input", typed);
  searchInput.addEventListener("keydown", pressedInSearch);
  tree.addEventListener("keydown", pressedInList);
  // Closing a directory hides its rows, the one in focus included.
  tree.addEventListener("toggle", markRows, true);
  tree.addEventListener("focusin", ({ target }) => {
    listFocus = target instanceof HTMLElement ? (target.dataset.row ?? null) : null;
    markRows();
  });
  tree.addEventListener("focusout", ({ relatedTarget }) => {
    // Once the user leaves the list, it is reached at the branch picked again.
    if (!drawing && !(relatedTarget instanceof Node && tree.contains(relatedTarget))) {
      listFocus = null;
      markRows();
    }
  });
  pane.addEventListener("keydown", (event) => {
    if (!event.defaultPrevented && escapeEmpties(event, reads.text())) {
      // Taken here, or a search field would empty itself and say nothing of it.
      event.preventDefault();
      searchInput.value = "";
      typed();
    }
  });

  function open(toShow: Repository): void {
    const another = toShow.root !== searchedRoot;
    repository = toShow;
    searchedRoot = toShow.root;
    forget(another);
    scroller.scrollTop = 0;
    draw();
  }

  /** Drops what was read, and the search too when it was of `another` Repository. */
  function forget(another: boolean): void {
    window.clearTimeout(searchTimer);
    reads.open(another);
    searchFocus = NO_FOCUS;
    listFocus = null;
    if (another) {
      searchInput.value = "";
      scrollBeforeSearch = 0;
      showFirstMatch = false;
      directories.searchEnded();
    }
  }

  function follow(root: string | null): void {
    if (searchedRoot !== null && root !== searchedRoot) {
      searchedRoot = null;
      forget(true);
    }
  }

  function close(): void {
    repository = null;
    forget(false);
    mark.hidden = true;
  }

  async function read(): Promise<PaneAnswer<PaneBranches> | null> {
    const shown = repository;
    if (shown === null) {
      return null;
    }
    const ticket = reads.readingWhole();
    // The setting may have changed elsewhere, as in the Branch selector or another tab.
    void settings().then(showGrouping);
    const [answer] = await Promise.all([answerOf(shown, ""), reads.searching() ? readSearch() : null]);
    if (!reads.whole(ticket, answer)) {
      return null;
    }
    if (answer.kind === "listed") {
      // By the names of the branches, not the directories listed, which are none while the branches are not grouped.
      for (const group of ["local", "remote"] as const) {
        directories.forgetEmpty(
          shown.root,
          group,
          labelsOf(answer.listed[group]).map((label) => label.name),
        );
      }
    }
    return answer;
  }

  /** What the core answers of the branches of `shown` that `search` finds. */
  async function answerOf(shown: Repository, search: string): Promise<PaneAnswer<PaneBranches>> {
    try {
      return { kind: "listed", listed: await readBranches(shown, search) };
    } catch (error) {
      return { kind: "failed", error };
    }
  }

  /** Lists what the search finds; an answer that a later text overtook is dropped. */
  async function readSearch(): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    const { ticket, search } = reads.readingSearch();
    const answer = await answerOf(shown, search);
    if (reads.found(ticket, answer)) {
      draw();
    }
  }

  /** The text of the search changed: an empty one shows every branch again at once, another is searched once the user stops. */
  function typed(): void {
    const searched = reads.searching();
    if (!searched) {
      scrollBeforeSearch = shownScroller().scrollTop;
    }
    reads.typed(searchInput.value);
    searchFocus = NO_FOCUS;
    window.clearTimeout(searchTimer);
    if (reads.searching()) {
      showFirstMatch = true;
      // All branches goes as a search starts. Until the answer to a later text comes, the row in focus stays marked, though
      // Enter picks none, so that the mark does not blink at every key.
      if (!searched || reads.caughtUp()) {
        draw();
      }
      searchTimer = window.setTimeout(() => void readSearch(), SEARCH_DELAY);
    } else if (searched) {
      showFirstMatch = false;
      directories.searchEnded();
      draw();
      // The branch picked, or where the list was when it is in a closed directory or there is none.
      const picked = host.chosen() === null ? undefined : pickedRow();
      if (picked === undefined) {
        shownScroller().scrollTop = scrollBeforeSearch;
      } else {
        reveal(picked);
      }
    }
  }

  function draw(): void {
    drawMark();
    if (repository === null) {
      return;
    }
    const root = repository.root;
    const shown = reads.shown();
    const held = tree.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.row : undefined;
    const scrolledTo = shownScroller().scrollTop;
    const chosen = host.chosen();
    const actions: BranchActions = {
      pick: (branch) => host.pick(branch.label),
      open: (branch) => host.goTo(branch.label),
      chosen,
    };
    const rows: HTMLElement[] = reads.searching() ? [] : [allBranches(chosen)];
    if (shown?.answer.kind === "listed") {
      const { listed } = shown.answer;
      for (const group of ["local", "remote"] as const) {
        if (listed[group].length === 0) {
          continue;
        }
        const heading = document.createElement("h4");
        heading.textContent = t(group === "local" ? "branchesLocal" : "branchesRemote");
        const closedDirectories = directories.of(root, group, shown.search !== "");
        const section = branchGroup(`log-branch-group-${group}`, heading, branchList(listed[group], { ...actions, closedDirectories }));
        asTree(section, group, chosen);
        rows.push(section);
      }
    }
    drawing = true;
    tree.replaceChildren(...rows);
    drawNote();
    drawing = false;
    markRows();
    shownScroller().scrollTop = scrolledTo;
    if (held !== undefined) {
      const row = visibleRows().find((found) => found.dataset.row === held);
      // A row that went, or that a closed directory hides, leaves the keys to the search.
      (row ?? searchInput).focus({ preventScroll: true });
    }
    if (showFirstMatch && reads.caughtUp()) {
      showFirstMatch = false;
      shownScroller().scrollTop = 0;
      const first = tree.querySelector<HTMLElement>("[data-active]") ?? note.firstElementChild;
      if (first instanceof HTMLElement) {
        reveal(first);
      }
    }
  }

  function allBranches(chosen: RefLabel | null): HTMLButtonElement {
    const every = document.createElement("button");
    every.type = "button";
    every.className = "branch-item list-row";
    every.dataset.testid = "log-all-branches";
    const name = document.createElement("span");
    name.className = "branch-name";
    name.textContent = t("logAllBranches");
    every.append(name, enterSign());
    showPlates([every], () => chosen === null);
    treeItem(every, ALL_ROW);
    every.setAttribute("aria-selected", String(chosen === null));
    every.addEventListener("click", () => host.pick(null));
    return every;
  }

  /**
   * Makes the group `section` part of the tree: its branches and directories items of it, each branch named whole and saying
   * whether it is the one picked, its folders told apart from its name.
   */
  function asTree(section: HTMLElement, group: "local" | "remote", chosen: RefLabel | null): void {
    const heading = section.querySelector("h4")!;
    heading.setAttribute("role", "presentation");
    const title = heading.querySelector<HTMLElement>(".branch-group-title")!;
    title.id = `${tree.id}-${group}`;
    section.setAttribute("role", "group");
    section.setAttribute("aria-labelledby", title.id);
    for (const items of section.querySelectorAll("ul")) {
      items.setAttribute("role", items.parentElement === section ? "none" : "group");
    }
    for (const part of section.querySelectorAll("li, details")) {
      part.setAttribute("role", "none");
    }
    for (const details of section.querySelectorAll("details")) {
      const summary = details.querySelector("summary")!;
      treeItem(summary, JSON.stringify([group, "directory", details.dataset.path]));
      summary.setAttribute("aria-expanded", String(details.open));
      details.addEventListener("toggle", () => summary.setAttribute("aria-expanded", String(details.open)));
    }
    for (const row of section.querySelectorAll<HTMLButtonElement>('[data-testid="branch"]')) {
      const label: RefLabel = { name: row.dataset.name!, kind: row.dataset.kind as RefLabel["kind"] };
      treeItem(row, rowOf(label));
      row.removeAttribute("aria-pressed");
      row.setAttribute("aria-label", label.name);
      row.setAttribute("aria-selected", String(chosen !== null && sameLabel(chosen, label)));
      const marks = row.querySelector<HTMLElement>(".branch-marks");
      if (marks !== null) {
        marks.id = elementId(`${tree.id}-marks`, row.dataset.row!);
        row.setAttribute("aria-describedby", marks.id);
      }
      // By its whole name, as when the branches are not grouped, its folders give way first.
      const shownName = row.querySelector<HTMLElement>(".branch-name")!;
      if (shownName.textContent!.includes("/")) {
        shownName.replaceChildren(pathView(shownName.textContent!, "", false));
      }
      row.append(enterSign());
    }
  }

  function treeItem(row: HTMLElement, key: string): void {
    row.id = elementId(tree.id, key);
    row.dataset.row = key;
    row.tabIndex = -1;
    row.setAttribute("role", "treeitem");
  }

  /** The sign of the row Enter picks, which styles.css shows on the one in focus. */
  function enterSign(): HTMLElement {
    const sign = document.createElement("span");
    sign.className = "branch-enter";
    sign.setAttribute("aria-hidden", "true");
    sign.append(icon("corner-down-left"));
    return sign;
  }

  /** Says under the list why the branches could not be read, or that the search found none, and reads out how many it found. */
  function drawNote(): void {
    const shown = reads.shown();
    const count = tree.querySelectorAll('[data-testid="branch"]').length;
    const searched = shown !== null && shown.search !== "" && shown.answer.kind === "listed";
    const next = shown?.answer.kind === "failed" ? shown.answer : searched && count === 0 ? shown.search : "";
    if (next !== noted) {
      noted = next;
      note.replaceChildren(
        ...(shown?.answer.kind === "failed"
          ? [host.errorView(shown.answer.error)]
          : next === ""
            ? []
            : [emptyState(paneEmpty(shown!.search), "compact")]),
      );
    }
    // With none found, the list says so.
    const said = !searched || count === 0 ? "" : count === 1 ? t("logBranchesFoundOne") : t("logBranchesFoundMany", { count: String(count) });
    if (found.textContent !== said) {
      found.textContent = said;
    }
  }

  function drawMark(): void {
    const chosen = host.chosen();
    mark.hidden = chosen === null || repository === null;
    if (chosen === null || filterName.dataset.name === chosen.name) {
      return;
    }
    filterName.dataset.name = chosen.name;
    filterName.replaceChildren(pathView(chosen.name, "", false));
    const said = t("logFilteredBy", { branch: chosen.name });
    filterPill.setAttribute("aria-label", said);
    filterPill.title = said;
  }

  /** The rows the keys walk, as they show: those of a closed directory do not. */
  function visibleRows(): HTMLElement[] {
    return [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter((row) => row.closest("details:not([open]) > ul") === null);
  }

  /** `rows` as `branches-pane-list.ts` reads them. */
  function paneRows(rows: HTMLElement[]): PaneRow[] {
    return rows.map((row) => {
      const key = row.dataset.row!;
      if (row.tagName === "SUMMARY") {
        return { key, kind: "directory", open: (row.parentElement as HTMLDetailsElement).open };
      }
      return { key, kind: key === ALL_ROW ? "all" : "branch" };
    });
  }

  /** Marks the row in focus of the search, and gives the list its one tab stop. */
  function markRows(): void {
    for (const marked of tree.querySelectorAll("[data-active]")) {
      marked.removeAttribute("data-active");
      marked.removeAttribute("data-walked");
    }
    const rows = visibleRows();
    const listed = paneRows(rows);
    let active: HTMLElement | undefined;
    // None while the list still shows what an earlier text found, so that Enter picks no branch of it.
    if (reads.caughtUp()) {
      const at = focusInSearch(listed, searchFocus, reads.searching());
      searchFocus = at.focus;
      active = rows[at.row];
    }
    if (active === undefined) {
      searchInput.removeAttribute("aria-activedescendant");
    } else {
      active.setAttribute("data-active", "");
      active.toggleAttribute("data-walked", searchFocus.walked);
      searchInput.setAttribute("aria-activedescendant", active.id);
    }
    const chosen = host.chosen();
    const stop = tabStopRow(listed, listFocus, chosen === null ? ALL_ROW : rowOf(chosen));
    rows.forEach((row, index) => (row.tabIndex = index === stop ? 0 : -1));
  }

  /** The row of the branch picked, or All branches, when it shows. */
  function pickedRow(): HTMLElement | undefined {
    const chosen = host.chosen();
    const wanted = chosen === null ? ALL_ROW : rowOf(chosen);
    return visibleRows().find((row) => row.dataset.row === wanted);
  }

  /** What scrolls: the list, or in a low window the whole pane. */
  function shownScroller(): HTMLElement {
    return getComputedStyle(pane).overflowY === "auto" ? pane : scroller;
  }

  /** Scrolls the list, or the pane, and nothing around it, to show `row` under what stays at its top. */
  function reveal(row: HTMLElement): void {
    const scrolls = shownScroller();
    const box = row.getBoundingClientRect();
    const view = scrolls.getBoundingClientRect();
    // In a low window the line of the search stays at the top, and elsewhere the title of the group of the row.
    const covered = scrolls === pane ? searchLine.offsetHeight : (row.closest(".branch-group")?.querySelector("h4")?.offsetHeight ?? 0);
    if (box.top < view.top + covered) {
      scrolls.scrollTop -= view.top + covered - box.top;
    } else if (box.bottom > view.bottom) {
      scrolls.scrollTop += box.bottom - view.bottom;
    }
  }

  function pressedInSearch(event: KeyboardEvent): void {
    const rows = reads.caughtUp() ? visibleRows() : [];
    const from = rows.findIndex((row) => row.hasAttribute("data-active"));
    const done = searchKey(event, paneRows(rows), from, listKey, stepOption);
    if (done === null) {
      return;
    }
    event.preventDefault();
    if (done.do === "nothing") {
      return;
    }
    if (done.do !== "focus") {
      rows[done.row]!.click();
      return;
    }
    searchFocus = { key: rows[done.row]?.dataset.row ?? null, walked: true };
    markRows();
    const row = rows[done.row];
    if (row === undefined) {
      shownScroller().scrollTop = 0;
    } else {
      reveal(row);
    }
  }

  function pressedInList(event: KeyboardEvent): void {
    const rows = visibleRows();
    const done = treeKey(event, paneRows(rows), rows.indexOf(event.target as HTMLElement), stepOption);
    if (done === null) {
      return;
    }
    if (done.do === "search") {
      // With the key left to do what it does, now in the search.
      searchInput.focus({ preventScroll: true });
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
      return;
    }
    event.preventDefault();
    // The search's alone, with no row to walk: the list has the focus on one.
    if (done.do === "nothing") {
      return;
    }
    const row = rows[done.row]!;
    if (done.do === "focus") {
      row.focus({ preventScroll: true });
      reveal(row);
    } else {
      row.click();
    }
  }

  function showGrouping(saved: Settings): void {
    grouped = saved.groupBranchesByDirectory;
    showGrouped(grouped);
  }

  async function changeGrouping(): Promise<void> {
    // Not `disabled`, which would take the focus from the toggle.
    if (saving) {
      return;
    }
    saving = true;
    try {
      showGrouping(await setGroupBranchesByDirectory(!grouped));
      await regroup();
    } catch (error) {
      host.failed(error);
    } finally {
      saving = false;
    }
  }

  async function regroup(): Promise<void> {
    // In view as the list is, the branch picked stays so, its directories opened if they were closed when not grouped.
    const chosen = host.chosen();
    if (repository !== null && (chosen?.kind === "local" || chosen?.kind === "remote") && pickedRow() !== undefined) {
      directories.of(repository.root, chosen.kind, reads.searching()).openTo(chosen.name);
    }
    await host.readAgain();
    const picked = host.chosen() === null ? undefined : pickedRow();
    if (picked !== undefined) {
      reveal(picked);
    }
  }

  return {
    open,
    follow,
    close,
    read,
    draw,
    isGone: (branch) => reads.lacks((listed) => [...labelsOf(listed.local), ...labelsOf(listed.remote)].some((label) => sameLabel(label, branch))),
    regroup,
  };
}

/** What tells the row of the branch `label` from the others. */
function rowOf({ kind, name }: RefLabel): string {
  return JSON.stringify([kind, name]);
}

/** Every branch `nodes` hold, in their directories or not. */
function labelsOf(nodes: BranchNode[]): RefLabel[] {
  return nodes.flatMap((node) => (node.kind === "directory" ? labelsOf(node.children) : [node.label]));
}
