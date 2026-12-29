// The branch selector: a popover over the views, opened from the current branch in the status area. It lists what HEAD is on with
// the operation half done there, and every branch and tag in the groups Recent, Local, Remote and Tags, with a search across them.
// Picking a local branch, a remote branch or a tag checks it out, and a new branch starts from HEAD. The menu of a branch checks
// it out too, or merges it into the current branch. Either closes it at once. The core lists, groups and searches the branches,
// checks them out and merges them; this draws them and keeps the options. Where the keys go, and what it says while it reads or
// an operation runs, is decided in `branch-selector-list.ts`.

import type { BlockedCheckout } from "./blocked-checkout-dialog";
import type { BlockedMerge } from "./blocked-merge-dialog";
import type { LostLocalCommits } from "./local-commits-dialog";
import { createListState, listKey, rowAfterRedraw, rowsToWalk, searchOrder, type ListBody } from "./branch-selector-list";
import { branchesOf, branchGroup, branchList, flatBranchList, upstreamMark, type BranchActions } from "./branch-tree";
import { createClosedDirectories, type BranchGroup } from "./closed-directories";
import {
  branches as readBranches,
  checkOutBranch,
  checkOutRemoteBranch,
  checkOutTag,
  checkoutBlocked,
  localCommitsWouldBeLost,
  mergeBlocked,
  mergeIntoCurrent,
  type CheckoutTarget,
  setGroupBranchesByDirectory,
  setShowRecentBranches,
  setShowTagsInBranchSelector,
  settings,
  type Branch,
  type BranchNode,
  type Branches,
  type CurrentBranch,
  type OperationInProgress,
  type RefLabel,
  type Repository,
  type Settings,
} from "./core";
import type { ClosingTab } from "./tab-lifecycle";
import { folderName, tabStops, tokenMs, type Elements } from "./dom";
import { emptyState } from "./empty-state";
import { branchesEmpty } from "./empty-states";
import { createFloatingMenu } from "./floating-list";
import { stepOption } from "./list-step";
import { icon, iconButton } from "./icons";
import { SHORT_HASH_LENGTH } from "./log-details";
import { isModalOpen } from "./modal-dialog";
import { operationInProgressView, type OperationsHost } from "./operation-in-progress";
import { t, type StringKey } from "./strings";
import { dismissTooltip } from "./tooltip";

/** What the branch selector needs from the window around it. */
export interface BranchSelectorHost extends ClosingTab {
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The folder of the Project the window shows, or null when it shows none, as once its tab closed. */
  project(): string | null;
  /** Opens the new branch dialog on a branch of `repository` that starts from HEAD. */
  newBranch(repository: Repository): void;
  /** How the branches are grouped, which the Branches pane follows too, changed. */
  groupingChanged(): void;
  /** HEAD of `repository` moved to another branch or commit. */
  headMoved(repository: Repository): void;
  /** Files block the checkout of `target` in `repository`, as `blocked` lists them, for the user to choose how to go on. */
  checkoutBlocked(repository: Repository, target: CheckoutTarget, blocked: BlockedCheckout): void;
  /** Files block the merge of `branch` into the current branch of `repository`, as `blocked` lists them, for the user to choose how to go on. */
  mergeBlocked(repository: Repository, branch: RefLabel, blocked: BlockedMerge): void;
  /** Checking out a remote branch of `repository` would lose the local commits `lost` tells of, for the user to choose what happens to them. */
  localCommitsWouldBeLost(repository: Repository, lost: LostLocalCommits): void;
  /** What shows the operation half done in the Repository, and takes the actions on it. */
  operations: OperationsHost;
  /** What runs in `repository` now, in words, or null. */
  running(repository: Repository): string | null;
  /** Calls `changed` whenever the long operations running change. Returns what stops it. */
  onRunningChange(changed: () => void): () => void;
  /** The view in view, which the selector opens over, below its header. */
  view(): HTMLElement;
  /** What HEAD is on in the Status area, which opens the selector, or null while it does not show. */
  opener(): HTMLElement | null;
  /** The selector is open on the Repository at `root`, over `box` of the window, or closed, with null. */
  shown(open: { root: string; box: DOMRect } | null): void;
  /** Takes away why the last checkout or merge picked here in `repository` failed, as another starts. */
  clearFailure(repository: Repository): void;
  /** Says that what `title` names failed in `repository` with `error`, once the selector is closed. */
  fail(repository: Repository, title: string, error: unknown): void;
}

export interface BranchSelector {
  /** Opens the selector on the branches of `repository`, or closes it when it is open on them. */
  toggle(repository: Repository): void;
  /** The views show the Repository at `root` now, or none: a selector open on another closes. */
  follow(root: string | null): void;
  /** Closes the selector. */
  close(): void;
}

/** How long the user stops typing before the branches are searched, in milliseconds. */
const SEARCH_DELAY = 150;

/** What one read of the branches listed, and the search it was read with. */
interface Listed {
  branches: Branches;
  operation: OperationInProgress | null;
  search: string;
}

/** A group of the selector. */
type GroupId = BranchGroup | "recent";

/** An option of what the selector lists, an item of its menu. */
interface ListOption {
  testId: string;
  label: StringKey;
  save: (on: boolean) => Promise<Settings>;
  read: (saved: Settings) => boolean;
}

const OPTIONS: ListOption[] = [
  {
    testId: "branch-selector-show-recent",
    label: "branchSelectorShowRecent",
    save: setShowRecentBranches,
    read: (saved) => saved.showRecentBranches,
  },
  {
    testId: "branch-selector-show-tags",
    label: "branchSelectorShowTags",
    save: setShowTagsInBranchSelector,
    read: (saved) => saved.showTagsInBranchSelector,
  },
  {
    testId: "branch-selector-group-by-directory",
    label: "branchesGroupByDirectory",
    save: setGroupBranchesByDirectory,
    read: (saved) => saved.groupBranchesByDirectory,
  },
];

export function createBranchSelector(element: Elements, host: BranchSelectorHost): BranchSelector {
  const view = element<HTMLElement>("branch-selector");
  const title = element<HTMLElement>("branch-selector-title");
  const searchInput = element<HTMLInputElement>("branch-selector-search");
  const groups = element<HTMLElement>("branch-selector-groups");
  const status = element<HTMLElement>("branch-selector-status");
  const noteRegion = element<HTMLElement>("branch-selector-note");
  const current = element<HTMLElement>("branch-selector-current");
  const list = element<HTMLElement>("branch-selector-list");
  const found = element<HTMLElement>("branch-selector-found");
  const optionsButton = element<HTMLButtonElement>("branch-selector-options");
  const optionsMenuView = element<HTMLElement>("branch-selector-options-menu");
  const closeButton = element<HTMLButtonElement>("branch-selector-close");
  const newBranchButton = element<HTMLButtonElement>("branch-selector-new-branch");

  let repository: Repository | null = null;
  let searchTimer: number | undefined;
  /** The settings as last read or saved. */
  let saved: Settings | null = null;
  /** What tells the row in focus from the others, or null while none is. */
  let focused: string | null = null;
  /** The directories the user closed since the selector opened: each time it opens, every one is open. */
  let closedDirectories = createClosedDirectories();
  /** What ends what an open selector listens to; null while it is closed. */
  let open: AbortController | null = null;
  /** What of the branches is drawn, so that they are drawn again only when that changes. */
  let drawn: ListBody<Listed> | null = null;

  const state = createListState<Listed>(
    {
      now: () => performance.now(),
      after: (ms, run) => {
        const timer = window.setTimeout(run, ms);
        return () => window.clearTimeout(timer);
      },
    },
    { reveal: tokenMs("--delay-progress-reveal"), hold: tokenMs("--duration-progress-min") },
    render,
  );

  const branchMenu = createBranchMenu(view);
  const optionsMenu = createFloatingMenu(optionsMenuView);
  const optionItems = OPTIONS.map(optionItem);
  optionsMenuView.replaceChildren(...optionItems);
  iconButton(optionsButton, "sliders-horizontal", t("branchSelectorOptions"));
  iconButton(newBranchButton, "plus", t("branchSelectorNewBranch"));
  iconButton(closeButton, "x", t("branchSelectorClose"));
  closeButton.title = t("branchSelectorCloseTooltip");
  closeButton.setAttribute("aria-keyshortcuts", "Escape");
  searchInput.placeholder = t("branchSelectorSearch");
  searchInput.setAttribute("aria-label", t("branchSelectorSearch"));
  list.setAttribute("aria-label", t("branchSelectorList"));

  /** What runs in the Repository, the first line of the list, and under it what stands for the branches. */
  const runsLine = document.createElement("p");
  runsLine.className = "branch-selector-note";
  runsLine.dataset.testid = "branch-selector-running";

  newBranchButton.addEventListener("click", () => {
    const shown = repository;
    if (shown !== null) {
      close("always");
      host.newBranch(shown);
    }
  });
  closeButton.addEventListener("click", () => close("always"));
  optionsButton.addEventListener("click", () => {
    if (optionsMenu.isOpen()) {
      optionsMenu.close();
    } else {
      optionsMenu.open({ button: optionsButton });
    }
  });
  searchInput.addEventListener("input", () => {
    focusRow(-1);
    groups.scrollTop = 0;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => void listBranches(), SEARCH_DELAY);
  });
  searchInput.addEventListener("keydown", pressedInSearch);
  // Closing a directory hides its rows, the one the keys were on included, as by a click on it.
  list.addEventListener("toggle", () => focusRow(rowAfterRedraw(visibleRows().map((row) => row.dataset.row!), focused)), true);
  // Tab goes round the search and the buttons: the rows are no tab stops.
  view.addEventListener("keydown", (event) => {
    // By its code too: WebKitGTK reports Shift+Tab with "Unidentified" as its key.
    if (event.key !== "Tab" && event.code !== "Tab") {
      return;
    }
    const stops = tabStops(view).filter((stop) => stop.closest(".context-menu") === null);
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const from = at >= 0 ? at : stops.indexOf(searchInput);
    event.preventDefault();
    optionsMenu.close();
    stops[(from + (event.shiftKey ? stops.length - 1 : 1)) % stops.length]?.focus();
  });
  // A row takes no focus from the search, which stays there.
  list.addEventListener("mousedown", (event) => {
    if (event.target instanceof Element && event.target.closest('[role="treeitem"], .branch-more') !== null) {
      event.preventDefault();
      searchInput.focus();
    }
  });
  // Nor does a click on what takes none, as the title, which would leave the keys with nothing to hear them.
  view.addEventListener("mouseup", () => {
    // The list, which scrolls, takes the focus from a click on a title of a group or under its rows.
    const nowhere = document.activeElement === document.body || document.activeElement === groups;
    if (nowhere && window.getSelection()?.isCollapsed !== false) {
      searchInput.focus();
    }
  });
  list.addEventListener("click", (event) => {
    const more = event.target instanceof Element ? event.target.closest<HTMLElement>(".branch-more") : null;
    const row = more?.parentElement?.querySelector<HTMLElement>('[data-testid="branch"]');
    if (more !== null && row !== null && row !== undefined) {
      const box = more.getBoundingClientRect();
      openMenu(row, { x: box.left, y: box.bottom });
    }
  });
  list.addEventListener("contextmenu", (event) => {
    const row = event.target instanceof Element ? event.target.closest("li")?.querySelector<HTMLElement>(':scope > [data-testid="branch"]') : null;
    if (row === null || row === undefined) {
      return;
    }
    event.preventDefault();
    // From the keyboard the menu opens on no point, so it opens at the branch.
    openMenu(row, event.clientX !== 0 || event.clientY !== 0 ? { x: event.clientX, y: event.clientY } : null);
  });

  function toggle(toShow: Repository): void {
    if (repository?.root === toShow.root) {
      close("always");
      return;
    }
    hide();
    repository = toShow;
    title.textContent = t("branchSelectorTitle", { name: folderName(toShow.root) });
    title.title = toShow.root;
    searchInput.value = "";
    focused = null;
    closedDirectories = createClosedDirectories();
    drawn = null;
    open = new AbortController();
    view.hidden = false;
    fit();
    watch(open.signal);
    state.open();
    state.running(host.running(toShow));
    void settings().then(showOptions);
    void listBranches();
    host.shown({ root: toShow.root, box: view.getBoundingClientRect() });
    searchInput.focus();
  }

  /** Takes the selector away, without saying where the focus goes. */
  function hide(): void {
    if (repository === null) {
      return;
    }
    repository = null;
    state.close();
    window.clearTimeout(searchTimer);
    open?.abort();
    open = null;
    branchMenu.close();
    optionsMenu.close();
    dismissTooltip();
    view.hidden = true;
    host.shown(null);
  }

  /**
   * Closes the selector, and takes the focus back to what HEAD is on: `always`, as when the user asks for it, or only when the
   * selector held it, as when the views give way to others.
   */
  function close(refocus: "always" | "held"): void {
    if (repository === null) {
      return;
    }
    const held = view.contains(document.activeElement) || document.activeElement === document.body;
    hide();
    if (refocus === "always" || held) {
      host.opener()?.focus({ preventScroll: true });
    }
  }

  /** While it is open: what closes it from outside, and what moves it or changes what it says. */
  function watch(signal: AbortSignal): void {
    document.addEventListener("keydown", pressedEscape, { capture: true, signal });
    document.addEventListener("pointerdown", pressedOutside, { capture: true, signal });
    const refit = (): void => {
      fit();
      if (repository !== null) {
        host.shown({ root: repository.root, box: view.getBoundingClientRect() });
      }
    };
    window.addEventListener("resize", refit, { signal });
    // The header of the view may grow under it too, as when an operation shows there.
    const header = viewHeader();
    if (header !== undefined) {
      const resized = new ResizeObserver(refit);
      resized.observe(header);
      signal.addEventListener("abort", () => resized.disconnect());
    }
    signal.addEventListener(
      "abort",
      host.onRunningChange(() => {
        // What ran may have moved HEAD or the branches.
        if (repository !== null && state.running(host.running(repository))) {
          void listBranches();
        }
      }),
    );
  }

  /** Escape closes the selector wherever the focus is; an open menu takes the first one. */
  function pressedEscape(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.isComposing || isModalOpen()) {
      return;
    }
    if (event.target instanceof Element && event.target.closest(".context-menu, .floating-list") !== null) {
      return;
    }
    // Taken here: nothing under the selector, as the diff or a file history, is left.
    event.preventDefault();
    event.stopPropagation();
    close("always");
  }

  /** A click outside closes the selector. The branch that opens it closes it by itself, and a dialog over it is not outside. */
  function pressedOutside({ target }: Event): void {
    if (!(target instanceof Element) || view.contains(target) || target.closest(`[aria-controls="${view.id}"]`) !== null || isModalOpen()) {
      return;
    }
    hide();
    // What the user pressed takes the focus, if it can; otherwise it goes back to the branch.
    window.setTimeout(() => {
      const now = document.activeElement;
      if (now === null || now === document.body || view.contains(now)) {
        host.opener()?.focus({ preventScroll: true });
      }
    });
  }

  /** The header of the view in view, which the selector stays below. */
  function viewHeader(): HTMLElement | undefined {
    return [...host.view().querySelectorAll<HTMLElement>(".view-header")].find((found) => found.getClientRects().length > 0);
  }

  /** Gives the selector the room between the header of the view and the foot, which styles.css sizes it within. */
  function fit(): void {
    const foot = view.closest<HTMLElement>(".window-foot")!;
    const header = viewHeader();
    view.style.setProperty("--room-above-foot", `${foot.getBoundingClientRect().top}px`);
    view.style.setProperty("--header-end", `${Math.max(0, header?.getBoundingClientRect().bottom ?? 0)}px`);
  }

  function optionItem(option: ListOption): HTMLButtonElement {
    const item = document.createElement("button");
    item.type = "button";
    item.dataset.testid = option.testId;
    item.setAttribute("role", "menuitemcheckbox");
    item.setAttribute("aria-checked", "false");
    const label = document.createElement("span");
    label.textContent = t(option.label);
    item.append(icon("check"), label);
    item.addEventListener("click", () => void saveOption(option, item));
    return item;
  }

  function showOptions(read: Settings): void {
    saved = read;
    OPTIONS.forEach((option, index) => optionItems[index]!.setAttribute("aria-checked", String(option.read(read))));
  }

  /** Saves one of the options of the selector, and lists the branches again as it says. */
  async function saveOption(option: ListOption, item: HTMLButtonElement): Promise<void> {
    // Not `disabled`, which would take the focus from the item, and close the menu with it.
    if (item.getAttribute("aria-disabled") === "true") {
      return;
    }
    item.setAttribute("aria-disabled", "true");
    try {
      const grouped = saved?.groupBranchesByDirectory;
      showOptions(await option.save(item.getAttribute("aria-checked") !== "true"));
      if (saved?.groupBranchesByDirectory !== grouped) {
        host.groupingChanged();
      }
      await listBranches();
    } catch (error) {
      state.optionFailed(error);
    } finally {
      item.removeAttribute("aria-disabled");
    }
  }

  /** Lists the branches the search finds; an answer an earlier read gives late is dropped. */
  async function listBranches(): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    const ticket = state.reading();
    const search = searchInput.value;
    try {
      const [branches, operation] = await Promise.all([readBranches(shown, search), host.operations.read(shown)]);
      state.listed(ticket, { branches, operation, search });
    } catch (error) {
      state.failed(ticket, error);
    }
  }

  /** Draws what the list says now. */
  function render(): void {
    if (repository === null) {
      return;
    }
    const body = state.body();
    const runs = state.runs();
    if (body !== drawn) {
      drawn = body;
      drawBranches(repository, body);
      drawNote(body);
    }
    const said = runs === null ? "" : t("branchSelectorRunning", { operation: runs });
    if (said === "") {
      runsLine.remove();
    } else if (runsLine.textContent !== said || !runsLine.isConnected) {
      runsLine.textContent = said;
      status.append(runsLine);
    }
    dimBranches(runs !== null);
  }

  /** Says under what runs what stands for the branches: that they are read, why they could not be, or that there are none. */
  function drawNote(body: ListBody<Listed>): void {
    let note: HTMLElement | null = null;
    if (body.kind === "reading") {
      note = document.createElement("p");
      note.className = "branch-selector-note";
      note.textContent = t("branchSelectorReading");
    } else if (body.kind === "failed") {
      note = host.errorView(body.error);
    } else if (body.kind === "listed" && list.childElementCount === 0) {
      const { branches, search } = body.listed;
      note = emptyState(branchesEmpty(search, saved?.showTagsInBranchSelector === true, branches.current), "compact");
    }
    noteRegion.replaceChildren(...(note === null ? [] : [note]));
  }

  /** Draws what HEAD is on and the groups of branches `body` holds, if any, keeping the row in focus where it is. */
  function drawBranches(shown: Repository, body: ListBody<Listed>): void {
    if (body.kind !== "listed") {
      current.replaceChildren();
      current.hidden = true;
      list.replaceChildren();
      found.textContent = "";
      focusRow(-1);
      return;
    }
    const { branches, operation, search } = body.listed;
    const searching = search.trim() !== "";
    const currentName = branches.current.kind === "branch" ? branches.current.name : null;
    current.hidden = searching;
    current.replaceChildren(...describeCurrent(branches.current));
    if (operation !== null) {
      current.append(operationInProgressView(operation));
    }
    const actions: BranchActions = { pick: (branch) => void pick(shown, branch) };
    const groupList = (id: BranchGroup, nodes: BranchNode[]): HTMLElement | null =>
      nodes.length === 0
        ? null
        : // A search finds branches by their whole names, so they show whole, in no directory.
          searching
          ? flatBranchList(searchOrder(branchesOf(nodes)), actions)
          : branchList(nodes, { ...actions, closedDirectories: closedDirectories(shown.root, id) });
    const sections = [
      group("recent", t("branchesRecent"), branches.recent.length === 0 ? null : flatBranchList(branches.recent, actions)),
      group("local", t("branchesLocal"), groupList("local", branches.local)),
      group("remote", t("branchesRemote"), groupList("remote", branches.remote)),
      group("tags", t("branchesTags"), groupList("tags", branches.tags)),
    ].filter((section) => section !== null);
    let made = 0;
    const nextId = () => `${list.id}-${made++}`;
    for (const { id, section } of sections) {
      asTree(section, id, { currentName, wholeNames: searching || id === "recent", nextId });
    }
    list.replaceChildren(...sections.map(({ section }) => section));
    const rows = visibleRows();
    focusRow(rowAfterRedraw(rows.map((row) => row.dataset.row!), focused));
    const count = new Set(
      [...list.querySelectorAll<HTMLElement>('[data-testid="branch"]')].map((row) => `${row.dataset.kind} ${row.dataset.name}`),
    ).size;
    // With none found, the list says so.
    found.textContent =
      !searching || count === 0 ? "" : count === 1 ? t("branchSelectorFoundOne") : t("branchSelectorFoundMany", { count: String(count) });
  }

  /** Dims the branches, which cannot be picked while an operation runs, or takes them back. */
  function dimBranches(dimmed: boolean): void {
    // The menu holds the focus: closed, it gives it back to the search.
    if (dimmed && branchMenu.close()) {
      searchInput.focus();
    }
    list.classList.toggle("blocked", dimmed);
    for (const row of list.querySelectorAll('[data-testid="branch"]')) {
      if (dimmed) {
        row.setAttribute("aria-disabled", "true");
      } else {
        row.removeAttribute("aria-disabled");
      }
    }
  }

  /** The rows the keys walk, as they show: those of a closed directory do not. */
  function visibleRows(): HTMLElement[] {
    return [...list.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter((row) => row.closest("details:not([open]) > ul") === null);
  }

  /** Puts the focus of the list on the row `index`, -1 for none. The focus itself stays in the search. */
  function focusRow(index: number): HTMLElement | null {
    const was = list.querySelector("[data-active]");
    was?.removeAttribute("data-active");
    was?.removeAttribute("aria-selected");
    const row = visibleRows()[index] ?? null;
    focused = row?.dataset.row ?? null;
    if (row === null) {
      searchInput.removeAttribute("aria-activedescendant");
    } else {
      row.setAttribute("data-active", "");
      row.setAttribute("aria-selected", "true");
      searchInput.setAttribute("aria-activedescendant", row.id);
    }
    return row;
  }

  /** Scrolls the list, and nothing around it, to show `row` under the title that stays at its top. */
  function reveal(row: HTMLElement): void {
    const box = row.getBoundingClientRect();
    const shown = groups.getBoundingClientRect();
    const band = row.closest(".branch-group")?.querySelector("h3")?.offsetHeight ?? 0;
    if (box.top < shown.top + band) {
      groups.scrollTop -= shown.top + band - box.top;
    } else if (box.bottom > shown.bottom) {
      groups.scrollTop += box.bottom - shown.bottom;
    }
  }

  function pressedInSearch(event: KeyboardEvent): void {
    const rows = rowsToWalk(visibleRows(), state.body(), searchInput.value);
    const from = rows.findIndex((row) => row.hasAttribute("data-active"));
    const kinds = rows.map((row) => (row.tagName === "SUMMARY" ? "directory" : "branch"));
    const done = listKey(event, kinds, from, state.runs() !== null, stepOption);
    if (done === null) {
      return;
    }
    event.preventDefault();
    switch (done.do) {
      case "focus": {
        const row = focusRow(done.row);
        if (row === null) {
          groups.scrollTop = 0;
        } else {
          reveal(row);
        }
        return;
      }
      case "checkOut":
      case "toggle":
        rows[done.row]!.click();
        return;
      case "menu":
        openMenu(rows[done.row]!, null);
        return;
    }
  }

  /** Opens the menu of the branch of `row` at `point`, or under the row. */
  function openMenu(row: HTMLElement, point: { x: number; y: number } | null): void {
    const shown = repository;
    const { name, kind } = row.dataset;
    if (shown === null || state.runs() !== null || name === undefined || !isRefKind(kind)) {
      return;
    }
    const label: RefLabel = { name, kind };
    const items: BranchMenuItem[] = [{ testId: "branch-menu-check-out", label: t("branchSelectorMenuCheckOut"), run: () => void pick(shown, { label }) }];
    if (row.dataset.merge !== undefined) {
      items.push({ testId: "branch-menu-merge", label: t("branchSelectorMenuMerge"), run: () => void merge(shown, label) });
    }
    // The row the keys were on is not the one the menu is of, and would look so.
    if (!row.hasAttribute("data-active")) {
      focusRow(-1);
    }
    const box = row.getBoundingClientRect();
    branchMenu.open(row, items, point?.x ?? box.left, point?.y ?? box.bottom, () => searchInput);
  }

  /** Checks out a local branch, a remote branch or a tag the user picked, and closes the selector at once. */
  async function pick(shown: Repository, branch: Pick<Branch, "label">): Promise<void> {
    const project = host.project();
    if (state.runs() !== null || project === null) {
      return;
    }
    const picked = checkoutOf(project, shown, branch);
    if (picked === null) {
      return;
    }
    const { target, run } = picked;
    close("always");
    host.clearFailure(shown);
    let failure: { error: unknown } | null = null;
    try {
      await run();
    } catch (error) {
      failure = { error };
    }
    host.whenOpen(() => {
      // A checkout that failed may still have moved HEAD, as when a hook after it fails.
      host.headMoved(shown);
      if (failure === null) {
        return;
      }
      const blocked = checkoutBlocked(failure.error);
      const lost = localCommitsWouldBeLost(failure.error);
      if (blocked !== null) {
        host.checkoutBlocked(shown, target, blocked);
      } else if (lost !== null) {
        host.localCommitsWouldBeLost(shown, lost);
      } else {
        host.fail(shown, t("branchSelectorCheckoutFailed", { target: branch.label.name }), failure.error);
      }
    });
  }

  /**
   * Merges `branch` into the current branch of `shown`, and closes the selector at once. A merge that stops on a conflict opens the
   * conflicts dialog, and files that block it open the blocked merge dialog.
   */
  async function merge(shown: Repository, branch: RefLabel): Promise<void> {
    const project = host.project();
    if (state.runs() !== null || project === null) {
      return;
    }
    close("always");
    host.clearFailure(shown);
    let failure: { error: unknown } | null = null;
    try {
      await mergeIntoCurrent(project, shown, branch);
    } catch (error) {
      failure = { error };
    }
    // As for a checkout.
    host.whenOpen(() => {
      host.headMoved(shown);
      if (failure === null) {
        return;
      }
      const blocked = mergeBlocked(failure.error);
      if (blocked !== null) {
        host.mergeBlocked(shown, branch, blocked);
      } else {
        host.fail(shown, t("branchSelectorMergeFailed", { branch: branch.name }), failure.error);
      }
    });
  }

  return {
    toggle,
    follow(root) {
      if (repository !== null && repository.root !== root) {
        close("held");
      }
    },
    close: () => close("held"),
  };
}

/**
 * The checkout picking `branch` of `repository`, a Repository of the Project at `project`, runs: of a local branch, a remote branch
 * or a tag, with the target it takes HEAD to. Null for HEAD itself.
 */
function checkoutOf(
  project: string,
  repository: Repository,
  branch: Pick<Branch, "label">,
): { target: CheckoutTarget; run: () => Promise<CurrentBranch> } | null {
  const { name, kind } = branch.label;
  switch (kind) {
    case "local":
      return { target: { kind: "branch", name }, run: () => checkOutBranch(project, repository, name) };
    case "remote":
      return { target: { kind: "remoteBranch", name, localCommits: null }, run: () => checkOutRemoteBranch(project, repository, name, null) };
    case "tag":
      return { target: { kind: "tag", name }, run: () => checkOutTag(project, repository, name) };
    case "head":
      return null;
  }
}

/** An item of the menu of a branch. */
interface BranchMenuItem {
  /** The `data-testid` of its item. */
  testId: string;
  /** The text of its item. */
  label: string;
  /** Acts on the branch the menu is of. */
  run(): void;
}

/** The menu of a branch in the selector, added to `container`. */
function createBranchMenu(container: HTMLElement): {
  open(row: HTMLElement, items: BranchMenuItem[], x: number, y: number, from: () => HTMLElement | null): void;
  /** Closes the menu, and says whether it held the focus. */
  close(): boolean;
} {
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.dataset.testid = "branch-menu";
  menu.setAttribute("role", "menu");
  container.append(menu);
  const floating = createFloatingMenu(menu);
  // The menu key opens it on the way down, and may ask for the system's menu on it on the way up.
  menu.addEventListener("contextmenu", (event) => event.preventDefault());
  /** The row of the branch the menu is of, marked while it is open. */
  let marked: HTMLElement | null = null;
  new MutationObserver(() => {
    if (menu.hidden) {
      marked?.removeAttribute("data-menu");
    }
  }).observe(menu, { attributeFilter: ["hidden"] });

  function open(row: HTMLElement, items: BranchMenuItem[], x: number, y: number, from: () => HTMLElement | null): void {
    const buttons = items.map((entry) => {
      const item = document.createElement("button");
      item.type = "button";
      item.dataset.testid = entry.testId;
      item.setAttribute("role", "menuitem");
      item.textContent = entry.label;
      item.addEventListener("click", () => {
        floating.close();
        entry.run();
      });
      return item;
    });
    menu.replaceChildren(...buttons);
    marked?.removeAttribute("data-menu");
    marked = row;
    row.setAttribute("data-menu", "");
    floating.open({ x, y, from });
  }

  function close(): boolean {
    const held = menu.contains(document.activeElement);
    floating.close();
    return held;
  }

  return { open, close };
}

/** Whether `kind`, as a branch button of the selector names it, is the kind of a reference. */
function isRefKind(kind: string | undefined): kind is RefLabel["kind"] {
  return kind === "local" || kind === "remote" || kind === "tag" || kind === "head";
}

/** A group of the selector, with its title, or null when it holds nothing. */
function group(id: GroupId, heading: string, list: HTMLElement | null): { id: GroupId; section: HTMLElement } | null {
  if (list === null) {
    return null;
  }
  const title = document.createElement("h3");
  title.textContent = heading;
  return { id, section: branchGroup(`branch-group-${id}`, title, list) };
}

/**
 * Makes the group `section` part of the tree of the selector: its branches and directories items of it, no tab stops, each with an
 * id, the current branch marked, and on each branch that can be merged the button that opens its menu. With `wholeNames`, the
 * folders of each name are told apart from it.
 */
function asTree(
  section: HTMLElement,
  id: GroupId,
  { currentName, wholeNames, nextId }: { currentName: string | null; wholeNames: boolean; nextId: () => string },
): void {
  const heading = section.querySelector("h3")!;
  heading.setAttribute("role", "presentation");
  const named = heading.querySelector<HTMLElement>(".branch-group-title")!;
  named.id = nextId();
  section.setAttribute("role", "group");
  section.setAttribute("aria-labelledby", named.id);
  for (const items of section.querySelectorAll("ul")) {
    items.setAttribute("role", items.parentElement === section ? "none" : "group");
  }
  for (const part of section.querySelectorAll("li, details")) {
    part.setAttribute("role", "none");
  }
  const treeItem = (row: HTMLElement, key: string): void => {
    row.id = nextId();
    row.dataset.row = key;
    row.tabIndex = -1;
    row.setAttribute("role", "treeitem");
  };
  for (const details of section.querySelectorAll("details")) {
    const summary = details.querySelector("summary")!;
    treeItem(summary, JSON.stringify([id, "directory", details.dataset.path]));
    summary.setAttribute("aria-expanded", String(details.open));
    details.addEventListener("toggle", () => summary.setAttribute("aria-expanded", String(details.open)));
  }
  for (const row of section.querySelectorAll<HTMLButtonElement>('[data-testid="branch"]')) {
    const name = row.dataset.name!;
    const kind = row.dataset.kind as RefLabel["kind"];
    treeItem(row, JSON.stringify([id, kind, name]));
    row.removeAttribute("aria-pressed");
    const shownName = row.querySelector<HTMLElement>(".branch-name")!;
    const cut = shownName.textContent!.lastIndexOf("/") + 1;
    if (wholeNames && cut > 0) {
      const folders = document.createElement("span");
      folders.className = "branch-folders";
      folders.textContent = shownName.textContent!.slice(0, cut);
      shownName.replaceChildren(folders, shownName.textContent!.slice(cut));
    }
    if (id === "local" && name === currentName) {
      row.classList.add("branch-current");
      row.setAttribute("aria-current", "true");
      shownName.after(icon("check"));
    }
    // A branch merges into the current one, which is not itself.
    if (kind === "remote" || (kind === "local" && name !== currentName)) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "branch-more";
      more.dataset.testid = "branch-more";
      iconButton(more, "ellipsis", t("branchSelectorMore", { name }));
      more.setAttribute("aria-haspopup", "menu");
      more.tabIndex = -1;
      row.dataset.merge = "";
      row.after(more);
    }
  }
}

/** What HEAD is on, and the incoming and outgoing commits of the current branch. */
function describeCurrent(head: CurrentBranch): HTMLElement[] {
  const name = document.createElement("span");
  name.className = "branch-selector-current-name";
  if (head.kind === "detached") {
    name.textContent = t("statusDetached", { hash: head.hash.slice(0, SHORT_HASH_LENGTH) });
    return [name];
  }
  name.textContent = t("branchSelectorCurrent", { branch: head.name });
  const mark = upstreamMark(head.upstream);
  return mark === null ? [name] : [name, mark];
}
