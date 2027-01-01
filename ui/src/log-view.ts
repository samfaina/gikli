// The log: the commit list with its graph, the search, filter and go-to above it, the branches
// pane before it, and what the selected commit changed and its details beside it. The user can put away
// either pane, and with little room they float over the graph, as `log-panes.ts` decides. Ctrl or Shift
// and a click select several commits, for an action on all of them such as cherry-pick or revert. The core reads
// the commits and lays out the graph a page at a time; this draws only the rows in view, and asks
// for the next page as the user nears the end. While it reads again, the commits on screen stay until the new ones come, and keep
// their place, as `log-rows.ts` decides; which error stays meanwhile, `log-messages.ts` decides, and how the read shows,
// `read-signal.ts`.

import type { BlockedCheckout } from "./blocked-checkout-dialog";
import { isBackEscape } from "./back";
import { createBranchesPane } from "./branches-pane";
import { branchesOf, sameLabel, type BranchGroups } from "./branch-tree";
import {
  anyCollapsed,
  collapse,
  collapseAll,
  expand,
  expandAll,
  isCollapsed,
  mergeKey,
  NONE_COLLAPSED,
  pressedOfMerges,
} from "./collapsed-merges";
import { createCommitMenu } from "./commit-menu";
import {
  checkOutRevision,
  checkoutBlocked,
  currentBranch,
  type CheckoutTarget,
  endLogRead,
  fetchAll,
  fetchBranch,
  fetchRestOfHistory,
  filteredLogReaches,
  goTo,
  goToBranch,
  goToSuggestions,
  type LogPage,
  logSearchHistory,
  mergesHiding,
  readLog,
  isFailure,
  settings,
  setShowLongEdges,
  type CollapsedMerges,
  type CurrentBranch,
  type GraphArrow,
  type GraphLine,
  type LogCursor,
  type LogFilter,
  type LogRow,
  type NewBranchBase,
  type RefLabel,
  type Repository,
  type TextSearch,
  type Upstream,
} from "./core";
import { pointAt, setWaiting, type Elements } from "./dom";
import { emptyState } from "./empty-state";
import { logEmpty } from "./empty-states";
import type { ClosingTab, TabLifecycle } from "./tab-lifecycle";
import { headerAction, renameAction, toggleAction } from "./header-actions";
import { keepPane, keptPanes } from "./kept-panes";
import { icon, iconButton, type IconName } from "./icons";
import { createCommitPanes, SHORT_HASH_LENGTH } from "./log-details";
import { createLogPanes, type Drawing, type LogPane } from "./log-panes";
import { isLeftOut } from "./left-out";
import { keepInPlace } from "./keep-in-place";
import { LANE_WIDTH, laneCenter, linePath, type NodePlace } from "./log-graph";
import { createLogMessages } from "./log-messages";
import { createLogRows, findInReads, goToOnceRead, questionOf, readToPlace, type KeptCommit, type Place } from "./log-rows";
import { askedOfLog, type Ticket } from "./read-signal";
import { createReadSignalView } from "./read-signal-view";
import { commitDate, keepRoomForDates } from "./listed-commit";
import { fitSummaries, summaryView } from "./log-summary";
import { pathInProject } from "./operations-view";
import { showPlates, watchLead } from "./row-plate";
import { makeIconSelect } from "./select";
import { createSidePane } from "./side-pane";
import { t } from "./strings";
import { suggestValues } from "./suggestion-field";

/** What the log view needs from the window around it. */
export interface LogViewHost extends ClosingTab {
  /** Reads the log of `repository` again with `read`, as {@link TabLifecycle.read} says when, so that a kept tab reads it once. */
  readAgain(repository: Repository, read: () => void): void;
  /** What to show for an error from the core. */
  errorView(error: unknown): HTMLElement;
  /** The folder of the Project shown, which the notification of a hook of a checkout is about, or null once its tab closed. */
  project(): string | null;
  /** The log opened, and is the view in view. */
  opened(): void;
  /** The log closed: the view it leaves takes another's place. */
  closed(): void;
  /** Opens the history of the file at `path` in `repository`. */
  showFileHistory(repository: Repository, path: string): void;
  /** Opens the new branch dialog on a branch of `repository` that starts from `base`, which the user knows as `baseName`. */
  newBranch(repository: Repository, base: NewBranchBase, baseName: string): void;
  /** HEAD of `repository` moved to another branch or commit. */
  headMoved(repository: Repository): void;
  /** Files block the checkout of `target` in `repository`, as `blocked` lists them, for the user to choose how to go on. */
  checkoutBlocked(repository: Repository, target: CheckoutTarget, blocked: BlockedCheckout): void;
  /** Opens the rename dialog on the local branch `name` of `repository`. */
  renameBranch(repository: Repository, name: string): void;
  /** Opens the delete dialog on the local branches of `repository`, with `ticked` ticked if it is one. */
  deleteBranches(repository: Repository, ticked: string | null): void;
  /** Undoes `commit`, the last commit of the current branch of `repository`. Rejects with a failure from the core. */
  undoCommit(repository: Repository, commit: string): Promise<void>;
  /** Cherry-picks `commits` of `repository` onto its current branch, oldest first. Rejects with a failure from the core. */
  cherryPick(repository: Repository, commits: string[]): Promise<void>;
  /** Reverts `commits` of `repository`, newest first, each with an inverse commit the commit panel commits. Rejects with a failure from the core. */
  revertCommits(repository: Repository, commits: string[]): Promise<void>;
}

export interface LogView {
  /** Shows the log of `repository` from its newest commit. */
  open(repository: Repository): void;
  /** Reads the log of `repository` again, with its branches, when it is the one shown and on screen. */
  refreshIfShown(repository: Repository): void;
  /** The views show the Repository at `root` now, or none. */
  follow(root: string | null): void;
  /** How the branches are grouped changed elsewhere: the Branches pane follows. */
  branchGroupingChanged(): void;
  /** Closes the log. */
  close(): void;
}

/** Commits to a page: enough to fill the list several times over. */
const PAGE_SIZE = 200;
/** Commits to a page read on the way to a commit further down, such as the parent an arrow leads to. */
const SEARCH_PAGE_SIZE = 5000;
/** The height of a row in pixels: --size-row. */
const ROW_HEIGHT = 28;
/** The room above the first row and below the last, in pixels: the padding of `.log-list`, --space-2. */
const ROWS_PADDING = 4;
/** Rows drawn beyond each end of the view, and how close to the end the next page is asked for. */
const ROWS_BEYOND_VIEW = 30;
/** The number of lane colors in the tokens: --lane-1 to --lane-7. */
const LANE_COLORS = 7;
/** How far an arrow of a cut edge stays from the edge of its row, in pixels. */
const ARROW_GAP = 3;
/** The length of the sides of an arrowhead, in pixels. */
const ARROWHEAD = 4;
/** The width of a line of the graph, in pixels: --line-graph. */
const GRAPH_LINE = 3;
/** The radius of a commit's station, to the middle of its 3 px ring: 14 px across in all. */
const STATION_RADIUS = 5.5;
/** The radius of the dot of a merge: 8 px across. */
const MERGE_RADIUS = 4;
/** A merge where HEAD is: a ring of 16 px in all, to the middle of its 3 px stroke, and a dot of 6 px, 2 px clear of it. */
const HEAD_MERGE_RADIUS = 6.5;
const HEAD_MERGE_DOT_RADIUS = 3;
/** The side of the square of a merge that hides commits, to the middle of its stroke: 16 px in all. */
const SQUARE_SIDE = 14;
/** The width of the stroke of that square: --line-outline. */
const SQUARE_STROKE = 2;
/** The width and height of the plus in that square. */
const PLUS_SIZE = 8;
/** The side of the square around the station of a merge that takes the pointer. */
const MERGE_TARGET_SIDE = 24;
/** --line-hairline, half of which the stroke of the plate of a hovered button adds on each side of it. */
const HAIRLINE = 1;
const SVG = "http://www.w3.org/2000/svg";

/** The merges collapsed in the log of each Repository, by its root, kept while gikli runs: as the log starts over and opens again. */
const collapsedByRepository = new Map<string, CollapsedMerges>();

/**
 * How a change of the merges collapsed keeps the log in place. With `keep`, its commit stays `offset` pixels below the top
 * of the list, or, when it `mayHide`, the merge that now hides it. With `moveSelection`, a selected commit the merges now
 * hide gives the selection to the merge that hides it. With `onlyIfShown`, the merge the user acted on, nothing changes when
 * the log, read again since it was on screen, no longer shows it, and the user is told so.
 */
interface CollapsedChange {
  keep?: { hash: string; offset: number; mayHide?: boolean };
  moveSelection?: boolean;
  onlyIfShown?: string;
}

export function createLogView(element: Elements, host: LogViewHost): LogView {
  const view = element<HTMLElement>("log");
  const title = element<HTMLElement>("log-title");
  const message = element<HTMLElement>("log-message");
  const historyCut = element<HTMLElement>("log-history-cut");
  const fetchRestButton = element<HTMLButtonElement>("log-fetch-rest");
  const list = element<HTMLElement>("log-list");
  const leadChanged = watchLead(list);
  const rowsView = element<HTMLElement>("log-rows");
  const longEdgesButton = element<HTMLButtonElement>("log-long-edges");
  const collapseAllButton = element<HTMLButtonElement>("log-collapse-all");
  const expandAllButton = element<HTMLButtonElement>("log-expand-all");
  const fetchButton = element<HTMLButtonElement>("log-fetch");
  const refreshButton = element<HTMLButtonElement>("log-refresh");
  const searchInput = element<HTMLInputElement>("log-search");
  const searchHistory = makeIconSelect(element<HTMLButtonElement>("log-search-history"), "history", t("logRecentSearches"));
  const regexOption = searchOption(element<HTMLButtonElement>("log-search-regex"), "regex", t("logSearchRegex"));
  const matchCaseOption = searchOption(element<HTMLButtonElement>("log-search-match-case"), "case-sensitive", t("logSearchMatchCase"));
  const goToBranchButton = element<HTMLButtonElement>("log-go-to-branch");
  const newBranchButton = element<HTMLButtonElement>("log-new-branch");
  const renameBranchButton = element<HTMLButtonElement>("log-rename-branch");
  const deleteBranchesButton = element<HTMLButtonElement>("log-delete-branches");
  const goToInput = element<HTMLInputElement>("log-go-to");
  const branchesPaneButton = element<HTMLButtonElement>("log-branches-pane");
  const detailsPaneButton = element<HTMLButtonElement>("log-details-pane");
  // Read from the root, which holds the tokens: the body of a tab is not always in the page.
  const sizes = getComputedStyle(document.documentElement);
  const size = (token: string): number => parseFloat(sizes.getPropertyValue(token));
  const paneLayout = createLogPanes({
    graphMin: size("--size-log-graph-min"),
    branches: size("--size-log-branches"),
    commitDetails: size("--size-log-side"),
    gap: size("--space-4"),
  });
  const sidePanes = {
    branches: createSidePane(element("log-branches"), branchesPaneButton, "panel-left", t("logBranchesPane")),
    commitDetails: createSidePane(element("log-side"), detailsPaneButton, "panel-right", t("logCommitDetailsPane")),
  };
  drawPanes({ panes: paneLayout.shown(), animate: false });
  branchesPaneButton.addEventListener("click", () => togglePane("branches"));
  detailsPaneButton.addEventListener("click", () => togglePane("commitDetails"));
  // The room of the cards says which panes have a column. A view out of view has none, and as it comes back it draws what was
  // kept meanwhile, as in another Project tab.
  new ResizeObserver(([entry]) => {
    const room = entry?.contentRect.width ?? 0;
    if (room > 0) {
      drawPanes(paneLayout.setKept(keptPanes()));
      drawPanes(paneLayout.resized(room));
    }
  }).observe(element<HTMLElement>("log-layout"));

  let repository: Repository | null = null;
  const log = createLogRows<LogRow>();
  const messages = createLogMessages<Node>();
  const kept = keepInPlace(message, list);
  const signal = createReadSignalView({
    anchor: element<HTMLElement>("log-read-signal"),
    list,
    showMiddle: (words) => {
      messages.readShows(words);
      say();
    },
  });
  /** The read of the commits the signal follows: the latest started from the top of the log. */
  let following: Ticket = 0;
  /** Where the latest read goes on, once its first page came. */
  let next: LogCursor | null = null;
  /** Whether the commits on screen go on past the last of them, also while the log is read again, when `next` is null. */
  let goesOn = false;
  /** The read of a page under way, if any. */
  let reading: Promise<boolean> | null = null;
  /** Tells the answer to the latest read from one that a refresh or a close overtook. */
  let latestRead = 0;
  let columns = 1;
  let drawScheduled = false;
  /** How far the list is scrolled and how high it is, as last seen: a list out of view says 0 of both. */
  let seen = { scrolled: 0, height: 0 };
  /** Where to scroll the list as it comes back into view, when its rows changed out of view. */
  let putBack: number | null = null;
  /** The hash of the selected commit, if any: the one whose changes and details show, and where a range selection starts. */
  let selected: string | null = null;
  /** The hashes of every selected commit, the one above among them. */
  let selection = new Set<string>();
  /** What the log shows, as the search, the branch filter and the merges collapsed set it. */
  let filter: LogFilter = { branches: [], text: null, collapsed: NONE_COLLAPSED };
  /** The branch the user chose in the branches pane to filter the log by, if any. */
  let chosen: RefLabel | null = null;
  /** Every local and remote branch of the Repository, as the core grouped them. */
  let listed: BranchGroups = { local: [], remote: [] };
  /** Whether long edges are drawn whole, as the setting is saved. */
  let longEdges = false;
  /** The searches the user ran, newest first, as the recent searches list them. */
  let searches: TextSearch[] = [];
  /** What HEAD is on, as the branches pane read it: its branch's bullet takes HEAD's place. Null until read. */
  let current: CurrentBranch | null = null;
  /** The read of where HEAD is, which the first page of the log waits for, so HEAD shows folded from the start. Never fails. */
  let headRead: Promise<void> = Promise.resolve();
  /** How many changes of the merges collapsed are under way. */
  let changing = 0;
  /** The change of the merges collapsed under way, which the next one waits for. */
  let collapsedChanges: Promise<void> = Promise.resolve();

  const panes = createCommitPanes(element, {
    errorView: (error) => host.errorView(error),
    goToCommit: (hash) => void goToCommit(hash, hash.slice(0, SHORT_HASH_LENGTH)),
    showFileHistory: (shown, path) => host.showFileHistory(shown, path),
    currentBranch: () => current,
  });
  const failed = (error: unknown): void => host.whenOpen(() => actionFailed(host.errorView(error)));
  const branchesPane = createBranchesPane(element, {
    errorView: (error) => host.errorView(error),
    chosen: () => chosen,
    pick: (branch) => chooseBranch(branch),
    goTo: (branch) => void goToBranchTip(branch),
    readAgain: async () => {
      if (repository !== null) {
        await listBranches(repository);
      }
    },
    failed,
    standIn: () => sidePanes.branches.standIn(),
  });
  const menu = createCommitMenu(view, failed, [
    {
      testId: "commit-check-out",
      label: () => t("logCommitMenuCheckOut"),
      run: (hash) => checkOutCommit(hash),
    },
    {
      testId: "commit-new-branch",
      label: () => t("logCommitMenuNewBranch"),
      run: async (hash) => {
        if (repository !== null) {
          host.newBranch(repository, { kind: "commit", hash }, hash.slice(0, SHORT_HASH_LENGTH));
        }
      },
    },
    {
      testId: "commit-undo",
      label: () => t("logCommitMenuUndoCommit"),
      run: async (hash) => {
        if (repository !== null) {
          await host.undoCommit(repository, hash);
        }
      },
    },
    {
      testId: "commit-cherry-pick",
      label: () => t("logCommitMenuCherryPick"),
      several: true,
      // A commit the current branch holds already has nothing to bring.
      enabled: (hashes) => log.areOnScreen(hashes, (row) => !row.onCurrentBranch),
      run: async (hashes) => {
        if (repository !== null) {
          // Oldest first: the menu has them newest first.
          await host.cherryPick(repository, [...hashes].reverse());
        }
      },
    },
    {
      testId: "commit-revert",
      label: () => t("logCommitMenuRevert"),
      several: true,
      // Only what the current branch holds can be undone on it, and git reverts a merge only against a parent the user picks.
      enabled: (hashes) => log.areOnScreen(hashes, (row) => row.onCurrentBranch && row.parents.length <= 1),
      run: async (hashes) => {
        if (repository !== null) {
          // Newest first, so each inverse commit undoes changes nothing after it touched.
          await host.revertCommits(repository, hashes);
        }
      },
    },
    {
      testId: "commit-collapse",
      label: () => t("logCommitMenuCollapse"),
      offered: ([hash, ...others]) => others.length === 0 && hash !== undefined && isMerge(hash) && !isCollapsed(filter.collapsed, hash),
      run: (hash) => collapseMerge(hash),
    },
    {
      testId: "commit-expand",
      label: () => t("logCommitMenuExpand"),
      offered: ([hash, ...others]) => others.length === 0 && hash !== undefined && isMerge(hash) && isCollapsed(filter.collapsed, hash),
      run: (hash) => expandMerge(hash),
    },
  ]);

  /** Makes `button` the toggle of an option of the search, which a click turns on or off and searches again with. */
  function searchOption(button: HTMLButtonElement, symbol: IconName, name: string): { isOn(): boolean; set(on: boolean): void } {
    let on = false;
    const show = toggleAction(button, symbol, name);
    const set = (next: boolean): void => {
      on = next;
      show(on);
    };
    button.addEventListener("click", () => {
      set(!on);
      if (searchInput.value !== "") {
        applyFilter();
      }
    });
    return { isOn: () => on, set };
  }

  /** Whether the commit `hash` on screen is a merge. */
  function isMerge(hash: string): boolean {
    return log.areOnScreen([hash], (row) => row.parents.length > 1);
  }

  list.setAttribute("aria-label", t("logCommits"));
  element<HTMLElement>("log-branches-title").textContent = t("logBranchesTitle");
  // Icon buttons in the narrow pane: the action in their name, what it acts on in their tooltip.
  iconButton(newBranchButton, "plus", t("logNewBranch"));
  newBranchButton.title = t("logNewBranchTitle");
  newBranchButton.addEventListener("click", () => {
    if (repository !== null) {
      const base: NewBranchBase = chosen === null ? { kind: "head" } : { kind: "branch", label: chosen };
      host.newBranch(repository, base, chosen === null ? "HEAD" : chosen.name);
    }
  });
  iconButton(renameBranchButton, "pencil", t("logRenameBranch"));
  renameBranchButton.title = t("logRenameBranchTitle");
  renameBranchButton.addEventListener("click", () => {
    if (repository !== null && chosen?.kind === "local") {
      host.renameBranch(repository, chosen.name);
    }
  });
  iconButton(deleteBranchesButton, "trash-2", t("logDeleteBranches"));
  deleteBranchesButton.title = t("logDeleteBranchesTitle");
  deleteBranchesButton.addEventListener("click", () => {
    if (repository !== null) {
      host.deleteBranches(repository, chosen?.kind === "local" ? chosen.name : null);
    }
  });
  iconButton(goToBranchButton, "locate", t("logGoToBranch"));
  goToBranchButton.title = t("logGoToBranchTitle");
  goToBranchButton.addEventListener("click", () => {
    if (chosen !== null) {
      void goToBranchTip(chosen);
    }
  });
  element<HTMLElement>("log-search-field").prepend(icon("search"));
  element<HTMLElement>("log-go-to-field").prepend(icon("locate"));
  // The placeholder is short, so more of it shows before the options; the field's name says it all.
  searchInput.placeholder = t("logSearchPlaceholder");
  searchInput.setAttribute("aria-label", t("logSearch"));
  goToInput.placeholder = t("logGoToPlaceholder");
  goToInput.setAttribute("aria-label", t("logGoTo"));
  element<HTMLElement>("log-history-cut-text").textContent = t("logHistoryCut");
  fetchRestButton.textContent = t("logFetchRest");
  fetchRestButton.addEventListener("click", () => void fetchRest());
  headerAction(fetchButton, "cloud-download", t("fetchAllRemotes"));
  labelFetchButton();
  fetchButton.addEventListener("click", () => void fetchChosen());
  headerAction(refreshButton, "refresh-cw", t("logRefresh"));
  refreshButton.addEventListener("click", refresh);
  const showLongEdges = toggleAction(longEdgesButton, "spline", t("logLongEdges"));
  longEdgesButton.addEventListener("click", () => void changeLongEdges());
  // The pair: Expand all merges is pressed while every merge is expanded, Collapse all merges while every one is collapsed.
  const showExpandAll = toggleAction(expandAllButton, "chevrons-up-down", t("logExpandAll"));
  expandAllButton.addEventListener("click", () => {
    if (changing === 0 && pressedOfMerges(filter.collapsed) !== "expanded") {
      void expandAllMerges();
    }
  });
  const showCollapseAll = toggleAction(collapseAllButton, "chevrons-down-up", t("logCollapseAll"));
  collapseAllButton.addEventListener("click", () => {
    if (changing === 0 && pressedOfMerges(filter.collapsed) !== "collapsed") {
      void collapseAllMerges();
    }
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      acted();
      applyFilter();
    }
  });
  // Clearing the search shows every commit again.
  searchInput.addEventListener("input", () => {
    if (searchInput.value === "" && filter.text !== null) {
      acted();
      applyFilter();
    }
  });
  searchHistory.addEventListener("change", runRecentSearch);
  // The branches and tags whose name holds what the user typed to go to. Before the listener below, so that the Enter that takes a
  // suggestion goes nowhere.
  const goToNames = suggestValues(goToInput, async (text) =>
    repository === null ? [] : (await goToSuggestions(repository, text)).map((label) => label.name),
  );
  goToInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.defaultPrevented && goToInput.value.trim() !== "") {
      acted();
      void goToRevision(goToInput.value);
    }
  });
  list.addEventListener("scroll", () => {
    listView();
    scheduleDraw();
  });
  // What a row draws of its bullets depends on the width of its column, which also changes as the log comes back into view,
  // and on the width of their names, which changes once their font loads.
  const fitRows = (): void => fitSummaries(rowsView);
  new ResizeObserver(() => {
    if (putBack !== null && list.clientHeight > 0) {
      list.scrollTop = putBack;
      putBack = null;
    }
    listView();
    fitRows();
  }).observe(list);
  list.addEventListener("keydown", onKey);
  rowsView.addEventListener("click", onClick);
  rowsView.addEventListener("contextmenu", onContextMenu);
  // Whatever the user presses in the log is their next action, which the error of the one before does not outlast. What an
  // error itself offers to press is not.
  view.addEventListener(
    "click",
    (event) => {
      const pressed = event.target instanceof Element ? event.target.closest("button, a, [data-expand], [data-target], .log-row") : null;
      if (pressed !== null && !message.contains(pressed) && pressed.getAttribute("aria-disabled") !== "true") {
        acted();
      }
    },
    true,
  );

  /** Shows what the log says above its commits. What already shows is left alone, as a screen reader would say it again. */
  function say(): void {
    const said = messages.shown();
    if (said.length !== message.childNodes.length || said.some((node, index) => message.childNodes[index] !== node)) {
      kept.around(() => message.replaceChildren(...said));
    }
  }

  /** A line of text the log says. */
  function note(text: string): HTMLElement {
    const paragraph = document.createElement("p");
    paragraph.className = "log-note";
    paragraph.textContent = text;
    return paragraph;
  }

  /** The user acts in the log. */
  function acted(): void {
    messages.acted();
    say();
  }

  /** An action of the user failed, as `why` says, until their next one. */
  function actionFailed(why: Node): void {
    messages.actionFailed(why);
    say();
  }

  function open(toShow: Repository): void {
    // The graph is drawn again as the window resizes, while the log is open; a closed one, as in a closed tab, is left alone.
    window.addEventListener("resize", scheduleDraw);
    // A bullet is as wide as its name asks, which a font that comes late changes.
    document.fonts.addEventListener("loadingdone", fitRows);
    repository = toShow;
    // The log can open on another Repository with no close between: the commits of the one before are not acted on in this one.
    log.clear();
    messages.clear();
    signal.clear();
    say();
    goesOn = false;
    columns = 1;
    emptyRows();
    selected = null;
    selection = new Set();
    panes.show(null, null);
    filter = { branches: [], text: null, collapsed: collapsedByRepository.get(toShow.root) ?? NONE_COLLAPSED };
    drawCollapseButtons();
    chosen = null;
    listed = { local: [], remote: [] };
    current = null;
    branchesPane.open(toShow);
    drawBranchActions();
    labelFetchButton();
    searchInput.value = "";
    goToInput.value = "";
    goToNames.forget();
    title.textContent = t("logTitle");
    historyCut.hidden = true;
    view.hidden = false;
    host.opened();
    drawPanes(paneLayout.opened());
    drawPanes(paneLayout.setKept(keptPanes()));
    // Escape is heard on the window, after the tooltips, so that one that hides a tooltip does no more (see back.ts).
    window.addEventListener("keydown", onEscape);
    putBack = null;
    scrollList(0);
    void settings().then((current) => {
      longEdges = current.showLongEdges;
      showLongEdges(longEdges);
    });
    headRead = readHead(toShow);
    void listBranches(toShow);
    void listSearches();
    void startOver();
    list.focus();
  }

  /** Checks out the commit `hash` on a detached HEAD, and reads the log again, as the labels on it moved. */
  async function checkOutCommit(hash: string): Promise<void> {
    const shown = repository;
    const project = host.project();
    if (shown === null || project === null) {
      return;
    }
    let failure: { error: unknown } | null = null;
    try {
      await checkOutRevision(project, shown, hash);
    } catch (error) {
      failure = { error };
    }
    host.whenOpen(() => {
      // A checkout that failed may still have moved HEAD, as when a hook after it fails.
      host.headMoved(shown);
      const blocked = failure === null ? null : checkoutBlocked(failure.error);
      if (blocked !== null) {
        host.checkoutBlocked(shown, { kind: "revision", revision: hash }, blocked);
      } else if (failure !== null) {
        actionFailed(host.errorView(failure.error));
      }
    });
  }

  function refreshIfShown(toRefresh: Repository): void {
    // Out of view, as under another view or another Project tab, it is read again once it comes back.
    if (repository?.root === toRefresh.root && view.getClientRects().length > 0) {
      refresh();
    }
  }

  /** Reads the log again, and the branches it can be filtered by, which may have changed. */
  function refresh(): void {
    if (repository !== null) {
      headRead = readHead(repository);
      void listBranches(repository);
    }
    void startOver();
  }

  /**
   * Reads which branch HEAD is on in `shown`, for its bullet to take HEAD's place. Without it, HEAD keeps a bullet of its own
   * until the branches pane is read.
   */
  async function readHead(shown: Repository): Promise<void> {
    try {
      const read = await currentBranch(shown);
      if (repository === shown) {
        current = read;
      }
    } catch {
      // listBranches says why, in the branches pane.
    }
  }

  /**
   * Lists the local and remote branches of `shown` in the branches pane, after every branch,
   * keeping the one chosen. Each local branch says how far it is from its upstream.
   */
  async function listBranches(shown: Repository): Promise<void> {
    // Go to has its chevron only while there is a name to suggest.
    goToNames.checkForAny();
    const read = await branchesPane.read();
    if (read === null || repository !== shown) {
      return;
    }
    if (read.kind === "failed") {
      // Without the branches, the pane offers every branch only, and says why.
      listed = { local: [], remote: [] };
      current = null;
      drawBranches();
      draw();
      return;
    }
    listed = read.listed;
    current = read.listed.current;
    // Only the whole list tells a branch that is gone from one the search of the pane leaves out.
    const gone = chosen !== null && branchesPane.isGone(chosen);
    if (gone) {
      chosen = null;
    }
    drawBranches();
    labelFetchButton();
    // HEAD folds into its branch's bullet, now that the log knows which branch it is on.
    draw();
    if (gone) {
      // The log was filtered by the branch, as when the user deleted or renamed it: it shows every branch
      // again. Not startOver alone, which would read the log filtered by the branch that is gone.
      applyFilter();
    }
  }

  /** Draws the branches pane, with the chosen branch marked, and the actions on it. */
  function drawBranches(): void {
    branchesPane.draw();
    drawBranchActions();
  }

  function drawBranchActions(): void {
    goToBranchButton.disabled = chosen === null;
    renameBranchButton.disabled = chosen?.kind !== "local";
  }

  /** Filters the log by `branch`, or shows every branch again for null. Choosing it again, as a double-click does, changes nothing. */
  function chooseBranch(branch: RefLabel | null): void {
    acted();
    const same = branch === null || chosen === null ? branch === chosen : sameLabel(branch, chosen);
    if (same) {
      return;
    }
    chosen = branch;
    drawBranches();
    labelFetchButton();
    applyFilter();
  }

  /** Selects the latest commit of `branch`, or says why it cannot. */
  async function goToBranchTip(branch: RefLabel): Promise<void> {
    acted();
    const shown = repository;
    if (shown === null) {
      return;
    }
    try {
      const hash = await goToBranch(shown, branch);
      if (repository === shown) {
        await goToCommit(hash, branch.name);
      }
    } catch (error) {
      if (repository === shown) {
        actionFailed(host.errorView(error));
      }
    }
  }

  /**
   * Names the fetch button for what it fetches, the branch chosen in the filter or every remote, and says the scope in its tooltip,
   * which the icon alone does not: its width never changes with the branch.
   */
  function labelFetchButton(): void {
    if (chosen === null) {
      // Before the log opens on a Repository, as when the view is made, the host is not asked for its Project.
      const project = repository === null ? null : host.project();
      const fetched = repository === null || project === null ? null : pathInProject(project, repository.root);
      nameFetchButton(t("fetchAllRemotes"), fetched === null ? null : t("fetchAllRemotesTitle", { repository: fetched }), fetched);
      return;
    }
    const picked = chosen;
    const branch = picked.name;
    const name = t("fetchBranch", { branch });
    if (picked.kind === "remote") {
      nameFetchButton(name, t("fetchRemoteBranchTitle", { branch }));
      return;
    }
    // Until the branches are read, the log does not know the upstream yet.
    const local = branchesOf(listed.local).find((listedBranch) => sameLabel(listedBranch.label, picked));
    nameFetchButton(name, local === undefined ? t("fetchLocalBranchTitle", { branch }) : localBranchFetchTitle(branch, local.upstream));
  }

  /** What the fetch button says in its tooltip of the local branch `branch`, which follows `upstream`. */
  function localBranchFetchTitle(branch: string, upstream: Upstream | null): string {
    // The core fetches only an upstream on a remote, and one that is gone from there cannot be fetched either.
    if (upstream === null || !upstream.onRemote) {
      return t("fetchLocalBranchNoUpstreamTitle", { branch });
    }
    return upstream.commits === null
      ? t("fetchLocalBranchGoneTitle", { branch, upstream: upstream.name })
      : t("fetchLocalBranchFromTitle", { branch, upstream: upstream.name });
  }

  /**
   * Gives the fetch button the accessible name `name` and the tooltip `title`, or `name` when there is none. The branches are read
   * again after each fetch with the pointer still on the button, which is why the tooltip is written with `renameAction`.
   */
  function nameFetchButton(name: string, title: string | null, named: string | null = null): void {
    // A Repository's path the tooltip names may hold spaces.
    if (named === null) {
      delete fetchButton.dataset.tooltipNamed;
    } else {
      fetchButton.dataset.tooltipNamed = named;
    }
    renameAction(fetchButton, name, title ?? name);
  }

  /** Fetches the branch chosen in the filter, or every remote when none is, and reads the log again. */
  async function fetchChosen(): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    // The branch chosen when the fetch starts, as the user may choose another while it runs.
    const picked = chosen;
    fetchButton.disabled = true;
    await fetched(fetchButton, shown, () => (picked === null ? fetchAll(shown) : fetchBranch(shown, picked)));
  }

  /** Runs `fetch`, which `button` asked for, and reads the log of `shown` again, or says why it failed. */
  async function fetched(button: HTMLButtonElement, shown: Repository, fetch: () => Promise<unknown>): Promise<void> {
    let failure: { error: unknown } | null = null;
    try {
      await fetch();
    } catch (error) {
      failure = { error };
    }
    host.whenOpen(() => {
      button.disabled = false;
      if (repository !== shown) {
        return;
      }
      if (failure === null) {
        host.readAgain(shown, refresh);
      } else {
        actionFailed(host.errorView(failure.error));
      }
    });
  }

  /** Offers the searches the user ran, newest first, with their options, beside the search field. */
  async function listSearches(): Promise<void> {
    searches = await logSearchHistory().catch(() => [] as TextSearch[]);
    searchHistory.offer(searches.map((search) => ({ value: recentSearchValue(search), label: recentSearchLabel(search) })));
    searchHistory.disabled = searches.length === 0;
  }

  /** What tells the search from the others, wherever it is among them. */
  function recentSearchValue(search: TextSearch): string {
    return JSON.stringify([search.text, search.regex, search.matchCase]);
  }

  /** The search as the recent searches name it: its text, and the options it has on. */
  function recentSearchLabel(search: TextSearch): string {
    const options: string[] = [];
    if (search.regex) {
      options.push(t("logSearchRegex"));
    }
    if (search.matchCase) {
      options.push(t("logSearchMatchCase"));
    }
    return options.length === 0 ? search.text : t("logRecentSearch", { text: search.text, options: options.join(", ") });
  }

  /** Runs again the search the user picked from the recent searches, with its text and options. */
  function runRecentSearch(): void {
    const picked = searches.find((search) => recentSearchValue(search) === searchHistory.value);
    searchHistory.value = "";
    if (picked === undefined) {
      return;
    }
    searchInput.value = picked.text;
    regexOption.set(picked.regex);
    matchCaseOption.set(picked.matchCase);
    applyFilter();
  }

  /** Reads the log again with the search and the branch filter as the user set them. */
  function applyFilter(): void {
    const text = searchInput.value;
    filter = {
      branches: chosen === null ? [] : [chosen],
      text: text === "" ? null : { text, regex: regexOption.isOn(), matchCase: matchCaseOption.isOn() },
      collapsed: filter.collapsed,
    };
    void startOver().then(() => listSearches());
  }

  /** Selects the commit `revision` names: a hash, a branch or a tag. */
  async function goToRevision(revision: string): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    try {
      const hash = await goTo(shown, revision);
      if (repository === shown) {
        await goToCommit(hash, revision.trim());
      }
    } catch (error) {
      if (repository === shown) {
        actionFailed(host.errorView(error));
      }
    }
  }

  /**
   * Selects the commit `hash`, which the user knows as `revision`, or says the log does not show it:
   * at once when none of the branches it is filtered by reach it or the search does not match it,
   * and otherwise once it is read.
   */
  async function goToCommit(hash: string, revision: string): Promise<void> {
    const shown = repository;
    let asked = filter;
    if (shown === null) {
      return;
    }
    // The answer is of no use once the log shows another repository or filters by something else.
    const stillAsked = () => repository === shown && filter === asked;
    // The merges to expand are read before the log: the time of that read counts from here.
    const mayExpand = anyCollapsed(asked.collapsed) && asked.text === null && !log.hasRead(hash);
    const before = mayExpand ? signal.preparing(askedOfLog(asked)) : null;
    const prepared = (): void => {
      if (before !== null) {
        signal.dropped(before);
      }
    };
    try {
      const reached = await filteredLogReaches(shown, asked, hash);
      if (!stillAsked()) {
        return;
      }
      // A commit collapsed merges hide shows once they are expanded; after Collapse all, as exceptions.
      if (reached && anyCollapsed(asked.collapsed) && asked.text === null && !log.hasRead(hash)) {
        const hiding = await mergesHiding(shown, asked, hash);
        if (!stillAsked()) {
          return;
        }
        if (hiding.length > 0) {
          // That times itself from here on.
          const expanded = changeCollapsed((merges) => expand(merges, hiding));
          prepared();
          await expanded;
          asked = filter;
        }
      }
      prepared();
      if (!stillAsked()) {
        return;
      }
      const came = reached
        ? await goToOnceRead({
            reading: () => reading !== null,
            find: () => placeOf(hash),
            left: () => !stillAsked(),
            select: () => select(hash),
            unread: () => log.read.length === 0 && log.onScreen.length > 0,
          })
        : "not shown";
      if (came === "not shown" && stillAsked()) {
        actionFailed(note(t("logNotShown", { revision })));
      }
    } catch (error) {
      if (stillAsked()) {
        actionFailed(host.errorView(error));
      }
    } finally {
      // Over already on every path but those that leave early.
      prepared();
    }
  }

  function close(): void {
    if (repository === null) {
      return;
    }
    window.removeEventListener("resize", scheduleDraw);
    window.removeEventListener("keydown", onEscape);
    document.fonts.removeEventListener("loadingdone", fitRows);
    repository = null;
    latestRead += 1;
    endReadOf(next);
    log.clear();
    messages.clear();
    signal.clear();
    next = null;
    reading = null;
    selected = null;
    selection = new Set();
    panes.show(null, null);
    emptyRows();
    branchesPane.close();
    view.hidden = true;
    host.closed();
  }

  /** Fetches the rest of the cut history, and reads the log again to show it whole. */
  async function fetchRest(): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    fetchRestButton.disabled = true;
    await fetched(fetchRestButton, shown, () => fetchRestOfHistory(shown));
  }

  function drawPanes(drawing: Drawing | null): void {
    if (drawing !== null) {
      sidePanes.branches.draw(drawing.panes.branches, drawing.animate);
      sidePanes.commitDetails.draw(drawing.panes.commitDetails, drawing.animate);
    }
  }

  /** Puts `pane` away or brings it back, and keeps it so when it has a column beside the graph. */
  function togglePane(pane: LogPane): void {
    const { drawing, keep } = paneLayout.toggle(pane);
    drawPanes(drawing);
    if (keep !== null) {
      void keepPane(keep.pane, keep.shown).catch(failed);
    }
  }

  /**
   * Escape closes the floating panes, from the log or from nowhere, unless something there took it first: a search with text
   * takes it to empty itself.
   */
  function onEscape(event: KeyboardEvent): void {
    const target = event.target;
    if (view.getClientRects().length === 0 || !(target === document.body || (target instanceof Node && view.contains(target)))) {
      return;
    }
    if ((target instanceof HTMLInputElement && target.type === "search" && target.value !== "") || !isBackEscape(event)) {
      return;
    }
    const drawing = paneLayout.escaped();
    if (drawing !== null) {
      event.preventDefault();
      drawPanes(drawing);
    }
  }

  /** Saves whether long edges are drawn whole, and reads the log again to draw them so. */
  async function changeLongEdges(): Promise<void> {
    // It waits for the change before.
    if (longEdgesButton.getAttribute("aria-disabled") === "true") {
      return;
    }
    setWaiting(longEdgesButton, true);
    // The setting is saved before the log is read: the time of the read counts from here.
    const before = signal.preparing(askedOfLog(filter));
    try {
      const saved = await setShowLongEdges(!longEdges);
      longEdges = saved.showLongEdges;
      showLongEdges(longEdges);
      const read = startOver();
      signal.dropped(before);
      await read;
    } catch (error) {
      signal.failed(before);
      showLongEdges(longEdges);
      actionFailed(host.errorView(error));
    } finally {
      setWaiting(longEdgesButton, false);
    }
  }

  /** Presses the one of Expand all merges and Collapse all merges that says how the merges are, or neither while some are of each. */
  function drawCollapseButtons(): void {
    const pressed = pressedOfMerges(filter.collapsed);
    showExpandAll(pressed === "expanded");
    showCollapseAll(pressed === "collapsed");
    setWaiting(expandAllButton, changing > 0);
    setWaiting(collapseAllButton, changing > 0);
  }

  /**
   * How far below the top the list would have with no error over it the row of the commit `hash` is, in pixels, or null when it
   * is not on screen. So an offset holds while an error comes or goes before it is used.
   */
  function offsetOf(hash: string): number | null {
    const index = log.onScreen.findIndex((row) => row.hash === hash);
    return index < 0 ? null : ROWS_PADDING + index * ROW_HEIGHT - listView().scrolled + kept.room();
  }

  /** The offset of a commit at the top of the list, as {@link offsetOf} counts it. */
  function topOffset(): number {
    return ROWS_PADDING + kept.room();
  }

  /** Collapses the merge `hash`, which stays where it is on screen, and selects it when it now hides the selected commit. */
  async function collapseMerge(hash: string): Promise<void> {
    const offset = offsetOf(hash);
    await changeCollapsed((merges) => collapse(merges, hash), {
      keep: offset === null ? undefined : { hash, offset },
      moveSelection: selected !== hash,
      onlyIfShown: hash,
    });
  }

  /** Expands the merge `hash`, which stays where it is on screen. */
  async function expandMerge(hash: string): Promise<void> {
    const offset = offsetOf(hash);
    await changeCollapsed((merges) => expand(merges, [hash]), {
      keep: offset === null ? undefined : { hash, offset },
      onlyIfShown: hash,
    });
  }

  /** The commit at the top of the list, if any. The end of a row that shows only in the room above the next one does not count. */
  function topRow(): LogRow | undefined {
    // The row at `ROWS_PADDING` below the edge, which cancels out the padding above the first row.
    return log.onScreen[Math.floor(list.scrollTop / ROW_HEIGHT)];
  }

  /** Collapses every merge, those that arrive later too. The commit at the top of the list, or the merge that now hides it, stays there. */
  async function collapseAllMerges(): Promise<void> {
    const top = topRow();
    await changeCollapsed(collapseAll, {
      keep: top === undefined ? undefined : { hash: top.hash, offset: topOffset(), mayHide: true },
      moveSelection: true,
    });
  }

  /** Expands every merge and forgets them; the commit at the top of the list stays there. */
  async function expandAllMerges(): Promise<void> {
    const top = topRow();
    const offset = top === undefined ? null : offsetOf(top.hash);
    await changeCollapsed(expandAll, { keep: top === undefined || offset === null ? undefined : { hash: top.hash, offset } });
  }

  /**
   * Reads the log again with the merges `change` makes of those collapsed, which the log of the Repository keeps while gikli
   * runs, keeping it in place as `how` says.
   */
  async function changeCollapsed(change: (merges: CollapsedMerges) => CollapsedMerges, how: CollapsedChange = {}): Promise<void> {
    const shown = repository;
    changing += 1;
    drawCollapseButtons();
    // The merges to collapse are read before the log: the time of the read counts from here.
    const before = signal.preparing(askedOfLog({ ...filter, collapsed: change(filter.collapsed) }));
    // One change at a time, each from the merges the one before left collapsed, so that a second does not undo the first.
    const run = collapsedChanges.then(() => (repository === shown ? readCollapsed(change(filter.collapsed), how, before) : undefined));
    collapsedChanges = run.catch(() => undefined);
    try {
      await run;
    } finally {
      signal.dropped(before);
      changing -= 1;
      drawCollapseButtons();
    }
  }

  /** Reads the log again with the merges `next` collapsed, for {@link changeCollapsed}, which `before` shows meanwhile. */
  async function readCollapsed(
    next: CollapsedMerges,
    { keep, moveSelection = false, onlyIfShown }: CollapsedChange,
    before: Ticket,
  ): Promise<void> {
    const shown = repository;
    if (shown === null) {
      return;
    }
    let anchor = keep?.hash ?? null;
    let moved: string | null = null;
    try {
      if (onlyIfShown !== undefined && (await leavesOut(shown, onlyIfShown))) {
        // A log with no commits says why already, be it a search with no match or a read that failed.
        if (repository === shown && log.onScreen.length > 0) {
          actionFailed(note(t("logNotShown", { revision: onlyIfShown.slice(0, SHORT_HASH_LENGTH) })));
        }
        return;
      }
      const asked: LogFilter = { ...filter, collapsed: next };
      // The commit itself, or the newest collapsed merge that hides it, which the log shows. A search hides nothing.
      const shownFor = async (hash: string): Promise<string> =>
        asked.text === null ? ((await mergesHiding(shown, asked, hash))[0] ?? hash) : hash;
      if (keep?.mayHide === true) {
        anchor = await shownFor(keep.hash);
      }
      if (moveSelection && selected !== null) {
        const instead = await shownFor(selected);
        moved = instead === selected ? null : instead;
      }
    } catch (error) {
      if (repository === shown) {
        signal.failed(before);
        actionFailed(host.errorView(error));
      }
      return;
    }
    if (repository !== shown) {
      return;
    }
    // The search or the branch filter may have changed meanwhile: only the merges collapsed change.
    filter = { ...filter, collapsed: next };
    collapsedByRepository.set(shown.root, next);
    drawCollapseButtons();
    if (moved !== null) {
      selected = moved;
      selection = new Set([moved]);
      panes.show(shown, moved);
    }
    const read = startOver(anchor === null ? undefined : { hash: anchor, offset: keep?.offset ?? topOffset() });
    signal.dropped(before);
    await read;
  }

  /** Whether the log of `shown` no longer shows the commit `hash`, which was on screen when the user acted on it, as {@link isLeftOut} says. */
  function leavesOut(shown: Repository, hash: string): Promise<boolean> {
    return isLeftOut<LogFilter>({
      asked: () => (repository === shown ? filter : null),
      isRead: () => log.hasRead(hash),
      reading: () => reading,
      isExcluded: (asked) => isExcluded(shown, asked, hash),
      find: () => placeOf(hash),
      isReadToTheEnd: () => next === null && log.read.length > 0,
    });
  }

  /** Whether the log of `shown` filtered by `asked` cannot show the commit `hash`, as the core says. */
  async function isExcluded(shown: Repository, asked: LogFilter, hash: string): Promise<boolean> {
    return !(await filteredLogReaches(shown, asked, hash)) || (await mergesHiding(shown, asked, hash)).length > 0;
  }

  /** Whether the commit `hash` is among those on screen. */
  function isOnScreen(hash: string): boolean {
    return log.areOnScreen([hash], () => true);
  }

  /** Selects the commit `hash`: at once when the log shows it, and otherwise as Go to does, expanding the merges that hide it. */
  function reveal(hash: string): void {
    if (log.hasRead(hash) || isOnScreen(hash)) {
      void select(hash);
    } else {
      void goToCommit(hash, hash.slice(0, SHORT_HASH_LENGTH));
    }
  }

  /**
   * Reads the log again from its newest commit. The commits on screen stay until the new ones come, which then keep the place of
   * the list, or put `keep` where it says. Resolves to whether the log came.
   */
  function startOver(keep?: KeptCommit): Promise<boolean> {
    endReadOf(next);
    log.startOver();
    next = null;
    reading = null;
    if (repository === null) {
      return Promise.resolve(false);
    }
    following = signal.reading(askedOfLog(filter));
    const read = readFirst(repository, filter, keep);
    reading = read;
    return read;
  }

  /** Reads the page of `count` commits after `after`. Resolves to whether it came, as {@link startOver} does. */
  function readPage(after: LogCursor, count = PAGE_SIZE): Promise<boolean> {
    if (repository === null) {
      return Promise.resolve(false);
    }
    const read = readNext(repository, filter, after, count);
    reading = read;
    return read;
  }

  /**
   * Reads the log of `shown` with `shownFilter` for {@link startOver}, as many pages as it takes to have the commit that keeps
   * the place, and puts their rows on screen in one step.
   */
  async function readFirst(shown: Repository, shownFilter: LogFilter, keep: KeptCommit | undefined): Promise<boolean> {
    latestRead += 1;
    const thisRead = latestRead;
    const question = questionOf(shownFilter);
    /** Where `keep` puts its commit, or else the place of the first commit in view, which may move while the log is read. */
    const place = (): Place => {
      const view = listView();
      // A list scrolled no further than for the error above it is at its top.
      const inView = view.scrolled <= kept.room() ? [] : log.inView(question, { ...view, rowHeight: ROW_HEIGHT });
      return keep === undefined
        ? { hashes: inView, offset: (inView[0] === undefined ? null : offsetOf(inView[0])) ?? topOffset() }
        : { hashes: [keep.hash, ...inView], offset: keep.offset };
    };
    // The first page reaches the commits in view now, with room for those that came above them.
    const sought = place().hashes.map((hash) => log.onScreen.findIndex((row) => row.hash === hash));
    const count = Math.max(PAGE_SIZE, Math.max(-1, ...sought) + 1 + ROWS_BEYOND_VIEW);
    try {
      const { rows, last, place: found } = await readToPlace<LogRow, LogCursor, LogPage>({
        page: async (after) => {
          // The first page waits for where HEAD is, a quick read, not for the whole branches pane.
          const [page] = await Promise.all([
            readLog(shown, shownFilter, after, after === null ? count : SEARCH_PAGE_SIZE),
            after === null ? headRead : null,
          ]);
          return page;
        },
        place,
        // A commit the core can tell nothing of, as one git pruned, keeps no place either.
        isGone: (hash) => isExcluded(shown, shownFilter, hash).catch(() => true),
        overtaken: () => thisRead !== latestRead,
      });
      if (thisRead !== latestRead) {
        endReadOf(last.next);
        return false;
      }
      reading = null;
      columns = 1;
      addRows(rows, last, shownFilter, question);
      // As high as the new rows before it scrolls, or the scroll would stop at the end of the old ones.
      sizeRows();
      const index = found === null ? -1 : log.onScreen.findIndex((row) => row.hash === found.hash);
      // With no commit to keep, the top of the list: under an error over it, as far as that has it scrolled, so that the
      // commits in view stay while the error does.
      const top = Math.min(list.scrollTop, kept.room());
      scrollList(index < 0 ? top : ROWS_PADDING + index * ROW_HEIGHT - (found?.offset ?? 0) + kept.room());
      draw();
      // The refs may have moved since the details of the selected commit were read.
      panes.readDetailsAgain();
      return true;
    } catch (error) {
      return readFailed(thisRead, error, keep);
    }
  }

  /** Reads the page after `after` of the log of `shown` for {@link readPage}, and draws it. */
  async function readNext(shown: Repository, shownFilter: LogFilter, after: LogCursor, count: number): Promise<boolean> {
    latestRead += 1;
    const thisRead = latestRead;
    try {
      const page = await readLog(shown, shownFilter, after, count);
      if (thisRead !== latestRead) {
        endReadOf(page.next);
        return false;
      }
      reading = null;
      addRows(page.rows, page, shownFilter, questionOf(shownFilter));
      draw();
      return true;
    } catch (error) {
      return readFailed(thisRead, error);
    }
  }

  /** Takes in `rows`, those of the read that ends in the page `last`, and says what it found. */
  function addRows(rows: readonly LogRow[], last: LogPage, shownFilter: LogFilter, question: string): void {
    log.add(rows, question);
    next = last.next;
    goesOn = next !== null;
    historyCut.hidden = !last.historyCut;
    columns = rows.reduce((widest, row) => Math.max(widest, columnsOf(row)), columns);
    const listed = log.read.length > 0;
    // A page of a search can find nothing while the search goes on through the history.
    const searching = !listed && next !== null;
    messages.readEnded(listed || searching ? null : emptyState(logEmpty(shownFilter), "full"));
    say();
    // A page read as the user scrolls ends no read the signal follows, as that one has ended.
    if (searching) {
      signal.searching(following);
    } else {
      signal.ended(following, listed ? askedOfLog(shownFilter).question : null);
    }
    panes.showUnselected(listed);
  }

  /** The read `thisRead` failed with `error`. The commits on screen stay, and can be used. */
  function readFailed(thisRead: number, error: unknown, keep?: KeptCommit): boolean | Promise<boolean> {
    if (thisRead !== latestRead) {
      return false;
    }
    reading = null;
    if (isFailure(error) && error.kind === "logChanged") {
      return startOver(keep);
    }
    messages.readFailed(host.errorView(error));
    say();
    signal.failed(following);
    panes.showUnselected(log.onScreen.length > 0);
    return false;
  }

  /** The place of the commit `hash` in the list, reading pages until it comes; -1 if it does not. */
  function placeOf(hash: string): Promise<number> {
    const shown = repository;
    return findInReads({
      index: () => log.read.findIndex((row) => row.hash === hash),
      read: () => reading ?? (next === null ? null : readPage(next, SEARCH_PAGE_SIZE)),
      started: () => latestRead,
      asked: () => (repository === shown ? questionOf(filter) : null),
    });
  }

  /**
   * Selects the commit `hash`, and scrolls it into view. Resolves to whether the log shows it. `how` keeps the other selected
   * commits: `toggle` adds it to them, or takes it out when it is among them, and `range` selects every commit from the one
   * selected before it to it.
   */
  async function select(hash: string, how: "only" | "toggle" | "range" = "only"): Promise<boolean> {
    // Among the commits on screen at once, also while the log is read again; one further down is read for first.
    if (!isOnScreen(hash) && (await placeOf(hash)) < 0) {
      return false;
    }
    const rows = log.onScreen;
    const index = rows.findIndex((row) => row.hash === hash);
    if (index < 0) {
      return false;
    }
    const from = rows.findIndex((row) => row.hash === selected);
    if (how === "range" && from >= 0) {
      selection = new Set(rows.slice(Math.min(from, index), Math.max(from, index) + 1).map((row) => row.hash));
    } else if (how === "toggle" && selection.has(hash) && selection.size > 1) {
      selection.delete(hash);
      // The changes and details shown go to another selected commit.
      hash = [...selection].at(-1) ?? hash;
    } else if (how === "toggle") {
      selection.add(hash);
    } else {
      selection = new Set([hash]);
    }
    // A range keeps starting from the same commit as the user stretches it.
    if (how !== "range" && selected !== hash) {
      selected = hash;
      panes.show(repository, hash);
    }
    // From the padding above the row to the padding below it, so that the edge of the list never cuts its plate.
    const top = index * ROW_HEIGHT;
    const bottom = top + ROWS_PADDING + ROW_HEIGHT + ROWS_PADDING;
    if (top < list.scrollTop) {
      list.scrollTop = top;
    } else {
      // What the notices cover at the bottom does not show the row either.
      const inView = list.clientHeight - (parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0);
      if (bottom > list.scrollTop + inView) {
        list.scrollTop = bottom - inView;
      }
    }
    draw();
    return true;
  }

  /**
   * The left and right arrows go to the parent and the child, the up and down arrows along the list, `+` and `-` expand and
   * collapse the merge selected, and the menu key or Shift+F10 opens the commit menu of the selected commits.
   */
  function onKey(event: KeyboardEvent): void {
    const rows = log.onScreen;
    const index = rows.findIndex((row) => row.hash === selected);
    const current = rows[index];
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const row = rowsView.querySelector<HTMLElement>(`.log-row[data-hash="${selected}"]`);
      if (row !== null) {
        const box = row.getBoundingClientRect();
        menu.open(log.selected(selection), box.left + 16, box.bottom, list);
      }
      return;
    }
    if (event.key === "Enter" && current !== undefined) {
      event.preventDefault();
      acted();
      drawPanes(paneLayout.commitChosen());
      return;
    }
    const change = mergeKey(event, { selection, onScreen: log.onScreen, merges: filter.collapsed, search: filter.text !== null, changing: changing > 0 });
    if (change !== null) {
      event.preventDefault();
      acted();
      void ("collapse" in change ? collapseMerge(change.collapse) : expandMerge(change.expand)).catch(failed);
      return;
    }
    let target: string | undefined;
    if (event.key === "ArrowLeft") {
      target = current?.parents[0];
    } else if (event.key === "ArrowRight") {
      target = current?.children[0];
    } else if (event.key === "ArrowDown") {
      target = rows[current === undefined ? 0 : index + 1]?.hash;
    } else if (event.key === "ArrowUp") {
      target = rows[current === undefined ? 0 : index - 1]?.hash;
    } else {
      return;
    }
    event.preventDefault();
    // While the log is read again, or once that failed, there is no going further than the commits on screen.
    if (target !== undefined && (log.read.length > 0 || isOnScreen(target))) {
      acted();
      // A child in the branch of a collapsed merge shows once the merge is expanded.
      reveal(target);
    }
  }

  /**
   * A click on the button of a merge that hides commits expands it, one on an arrow of a cut edge goes to the commit at its other end,
   * and one elsewhere on a row selects it: with Ctrl, or Cmd on macOS, beside the commits selected already, or takes it out
   * of them, and with Shift with every commit up to it.
   */
  function onClick(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    const mark = target?.closest<SVGElement>("[data-expand]");
    const arrow = target?.closest<SVGElement>("[data-target]");
    const row = target?.closest<HTMLElement>(".log-row");
    if (mark?.dataset.expand !== undefined) {
      void expandMerge(mark.dataset.expand);
    } else if (arrow?.dataset.target !== undefined) {
      reveal(arrow.dataset.target);
    } else if (row?.dataset.hash !== undefined) {
      const how = event.shiftKey ? "range" : event.ctrlKey || event.metaKey ? "toggle" : "only";
      void select(row.dataset.hash, how);
      drawPanes(paneLayout.commitChosen(how));
    }
  }

  /** A right click on a row opens the commit menu of the selected commits, when it is one of them, or else selects it alone first. */
  function onContextMenu(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    const hash = target?.closest<HTMLElement>(".log-row")?.dataset.hash;
    if (hash === undefined) {
      return;
    }
    // Opening the menu leaves the error of the action before, whose going would move the commit from under the menu; the
    // action chosen in it takes it away.
    event.preventDefault();
    if (selection.has(hash)) {
      menu.open(log.selected(selection), event.clientX, event.clientY, list);
      return;
    }
    void select(hash);
    menu.open([hash], event.clientX, event.clientY, list);
  }

  /** Takes every row off the list, which then points at none. */
  function emptyRows(): void {
    rowsView.replaceChildren();
    pointAt(list, undefined);
  }

  function scheduleDraw(): void {
    if (!drawScheduled) {
      drawScheduled = true;
      requestAnimationFrame(() => {
        drawScheduled = false;
        draw();
      });
    }
  }

  /** How far the list is scrolled and how high it is. */
  function listView(): { scrolled: number; height: number } {
    if (list.clientHeight > 0) {
      seen = { scrolled: list.scrollTop, height: list.clientHeight };
    }
    return seen;
  }

  /** Scrolls the list to `top` pixels, once it is back in view when it is out of it. */
  function scrollList(top: number): void {
    seen = { ...seen, scrolled: Math.max(0, top) };
    putBack = list.clientHeight > 0 ? null : seen.scrolled;
    list.scrollTop = top;
  }

  /** Makes room for every row of the commits on screen, and one more while there are commits past them. */
  function sizeRows(): void {
    rowsView.style.height = `${(log.onScreen.length + (goesOn ? 1 : 0)) * ROW_HEIGHT}px`;
  }

  /** Draws the rows in view, and asks for the next page when they come near the last one read. */
  function draw(): void {
    if (repository === null) {
      return;
    }
    const firstInView = Math.floor(list.scrollTop / ROW_HEIGHT);
    const inView = Math.ceil(list.clientHeight / ROW_HEIGHT);
    const rows = log.onScreen;
    const start = Math.max(0, firstInView - ROWS_BEYOND_VIEW);
    const end = Math.min(rows.length, firstInView + inView + ROWS_BEYOND_VIEW);
    sizeRows();
    list.style.setProperty("--log-graph-width", `${columns * LANE_WIDTH}px`);
    list.style.setProperty("--log-row-height", `${ROW_HEIGHT}px`);
    const drawn = rows
      .slice(start, end)
      .map((row, index) => rowView(row, start + index, columns, selection.has(row.hash), current));
    // Its place among every commit of the log, not only those drawn: how many there are is unknown while pages are left to read.
    const count = String(goesOn ? -1 : rows.length);
    drawn.forEach((row, index) => {
      row.id = `${rowsView.id}-${row.dataset.hash}`;
      row.setAttribute("aria-posinset", String(start + index + 1));
      row.setAttribute("aria-setsize", count);
    });
    showPlates(
      drawn,
      (row) => selection.has(row.dataset.hash as string),
      (row) => row.dataset.hash === selected,
    );
    rowsView.replaceChildren(...drawn);
    pointAt(list, drawn.find((row) => row.dataset.hash === selected));
    leadChanged();
    fitSummaries(rowsView);
    if (next !== null && reading === null && end + ROWS_BEYOND_VIEW >= rows.length) {
      void readPage(next);
    }
  }

  function branchGroupingChanged(): void {
    if (repository !== null) {
      void branchesPane.regroup();
    }
  }

  return { open, refreshIfShown, follow: (root) => branchesPane.follow(root), branchGroupingChanged, close };
}

/** Lets the core go of the read that the page at `cursor` goes on with, which the log does not read, if any. Nothing depends on it. */
function endReadOf(cursor: LogCursor | null): void {
  if (cursor !== null) {
    endLogRead(cursor).catch(() => undefined);
  }
}

/** How many columns of the graph `row` takes. */
function columnsOf(row: LogRow): number {
  const { graph } = row;
  const lines = [...graph.above, ...graph.below].flatMap((line) => [line.from, line.to]);
  const arrows = [...graph.arrowsUp, ...graph.arrowsDown].map((arrow) => arrow.column);
  return Math.max(graph.column, ...lines, ...arrows) + 1;
}

/** The row of `row`'s commit. */
function rowView(row: LogRow, index: number, columns: number, selected: boolean, current: CurrentBranch | null): HTMLElement {
  const view = document.createElement("div");
  view.className = "log-row list-row";
  view.classList.toggle("current-branch", row.onCurrentBranch);
  view.classList.toggle("own", row.own);
  view.dataset.testid = "log-row";
  view.dataset.hash = row.hash;
  view.setAttribute("role", "option");
  view.setAttribute("aria-selected", String(selected));
  view.style.top = `${index * ROW_HEIGHT}px`;
  // The refs of the commit are bullets in the color of its lane.
  view.style.setProperty("--label-lane", `var(--${laneColor(row.graph.column).slice("log-".length)})`);
  const author = cell("log-author", row.committerDiffers ? `${row.author}*` : row.author);
  if (row.committerDiffers) {
    author.title = t("logCommitterDiffers");
  }
  const words = stationWords(row);
  view.append(
    ...(words === null ? [] : [cell("log-station-words visually-hidden", words)]),
    graphView(row, columns),
    summaryView(row, current),
    author,
    keepRoomForDates(cell("log-date", commitDate(row.committedAt))),
    cell("log-hash", row.hash.slice(0, SHORT_HASH_LENGTH)),
  );
  return view;
}

/** Whether HEAD is on `row`'s commit. */
function isHead(row: LogRow): boolean {
  return row.labels.some((label) => label.kind === "head");
}

/** What the station of `row` shows, in words for assistive technology, or null for a commit like any other. */
function stationWords(row: LogRow): string | null {
  const said: string[] = [];
  if (row.parents.length > 1) {
    said.push(t(row.hidesCommits ? "logMergeCommitHidden" : "logMergeCommit"));
  }
  if (isHead(row)) {
    said.push(t("logWhereHeadIs"));
  }
  if (row.historyCut) {
    said.push(t("logRowHistoryCut"));
  }
  return said.length === 0 ? null : said.join(", ");
}

function cell(className: string, text: string): HTMLElement {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

/**
 * The graph of `row`, as wide as `columns` lanes: its lines, then its station over them. A merge also has a square around its
 * station that takes the pointer, with the heads of the arrows of its cut edges clickable over it. It is hidden from assistive
 * technology, which gets what it says from the words of the row.
 */
function graphView(row: LogRow, columns: number): SVGElement {
  const graph = document.createElementNS(SVG, "svg");
  graph.classList.add("log-graph");
  graph.setAttribute("aria-hidden", "true");
  graph.setAttribute("width", String(columns * LANE_WIDTH));
  graph.setAttribute("height", String(ROW_HEIGHT));
  const middle = ROW_HEIGHT / 2;
  const node: NodePlace = { column: row.graph.column, y: middle };
  if (row.hidesCommits) {
    // Behind the lines, and shown while the pointer is on the button.
    graph.append(squareView(node, "log-collapsed-mark-plate", MERGE_TARGET_SIDE - HAIRLINE));
  }
  for (const line of row.graph.above) {
    graph.append(lineView(line, 0, middle, node));
  }
  for (const line of row.graph.below) {
    graph.append(lineView(line, middle, ROW_HEIGHT, node));
  }
  const arrows = [
    ...row.graph.arrowsUp.map((arrow) => ({ arrow, end: ARROW_GAP, label: t("logGoToChild") })),
    ...row.graph.arrowsDown.map((arrow) => ({ arrow, end: ROW_HEIGHT - ARROW_GAP, label: t("logGoToParent") })),
  ];
  for (const { arrow, end, label } of arrows) {
    graph.append(arrowView(arrow, node, end, label));
  }
  const station = stationView(row, node);
  if (row.historyCut) {
    graph.append(cutView(node, station.reach));
  }
  graph.append(station.view);
  if (row.parents.length > 1) {
    graph.append(mergeTargetView(row, node), ...arrows.map(({ arrow, end, label }) => arrowTipView(arrow, node, end, label)));
  }
  return graph;
}

/**
 * The station of `row`'s commit at `node`, and how far it reaches below its centre. A commit is a ring filled with the card, and
 * a merge a dot; a merge that hides commits is a square with a plus. Where HEAD is, a commit and that square are filled in their
 * lane, and a merge is a ring around a dot.
 */
function stationView(row: LogRow, node: NodePlace): { view: SVGElement; reach: number } {
  const view = document.createElementNS(SVG, "g");
  view.classList.add(laneColor(node.column));
  const head = isHead(row);
  if (row.hidesCommits) {
    const x = laneCenter(node.column);
    const plus = document.createElementNS(SVG, "path");
    plus.classList.add("log-station-plus");
    plus.setAttribute("d", `M ${x - PLUS_SIZE / 2} ${node.y} H ${x + PLUS_SIZE / 2} M ${x} ${node.y - PLUS_SIZE / 2} V ${node.y + PLUS_SIZE / 2}`);
    view.append(squareView(node, "log-station log-station-square", SQUARE_SIDE), plus);
    view.classList.toggle("log-station-head", head);
    return { view, reach: (SQUARE_SIDE + SQUARE_STROKE) / 2 };
  }
  if (row.parents.length <= 1) {
    view.append(circleView(node, "log-station", STATION_RADIUS));
    view.classList.toggle("log-station-head", head);
    return { view, reach: STATION_RADIUS + GRAPH_LINE / 2 };
  }
  if (head) {
    view.append(circleView(node, "log-station", HEAD_MERGE_RADIUS), circleView(node, "log-station-dot", HEAD_MERGE_DOT_RADIUS));
    return { view, reach: HEAD_MERGE_RADIUS + GRAPH_LINE / 2 };
  }
  view.append(circleView(node, "log-station-dot", MERGE_RADIUS));
  return { view, reach: MERGE_RADIUS };
}

/** A circle of `radius` around `node`. */
function circleView(node: NodePlace, className: string, radius: number): SVGElement {
  const circle = document.createElementNS(SVG, "circle");
  circle.setAttribute("class", className);
  circle.setAttribute("cx", String(laneCenter(node.column)));
  circle.setAttribute("cy", String(node.y));
  circle.setAttribute("r", String(radius));
  return circle;
}

/** A square of `side` around `node`, with the corners its class gives it. */
function squareView(node: NodePlace, className: string, side: number): SVGElement {
  const square = document.createElementNS(SVG, "rect");
  square.setAttribute("class", className);
  square.setAttribute("x", String(laneCenter(node.column) - side / 2));
  square.setAttribute("y", String(node.y - side / 2));
  square.setAttribute("width", String(side));
  square.setAttribute("height", String(side));
  return square;
}

/**
 * What takes the pointer around the station of the merge `row` at `node`. It says in its tooltip that it is a merge, and a click
 * there selects the row. On a merge that hides commits it is the button that expands it.
 */
function mergeTargetView(row: LogRow, node: NodePlace): SVGElement {
  const group = document.createElementNS(SVG, "g");
  if (row.hidesCommits) {
    group.classList.add("log-collapsed-mark");
    group.dataset.testid = "log-collapsed-mark";
    group.dataset.expand = row.hash;
  }
  // As an attribute, which gikli's tooltip reads, and not as an SVG title, which the system would show.
  group.setAttribute("title", t(row.hidesCommits ? "logExpandMerge" : "logMergeCommit"));
  group.append(squareView(node, "log-merge-target", MERGE_TARGET_SIDE));
  return group;
}

/** `line`, from the height `top` to the height `bottom`, in the color of the branch it belongs to: the one further right. */
function lineView(line: GraphLine, top: number, bottom: number, node: NodePlace): SVGElement {
  const view = document.createElementNS(SVG, "path");
  view.classList.add(laneColor(Math.max(line.from, line.to)));
  view.setAttribute("d", linePath(line, top, bottom, node));
  return view;
}

/**
 * The arrow of a cut edge: a line from `node` to the arrow's column at the height `end`, the top or the bottom of the row,
 * with its head there. A click on it goes to the commit at the other end.
 */
function arrowView(arrow: GraphArrow, node: NodePlace, end: number, label: string): SVGElement {
  const group = arrowLink(arrow, "log-arrow", label);
  group.classList.add(laneColor(Math.max(node.column, arrow.column)));
  const x = laneCenter(arrow.column);
  const up = end < node.y;
  const shaft = document.createElementNS(SVG, "path");
  shaft.setAttribute(
    "d",
    up
      ? linePath({ from: arrow.column, to: node.column }, end, node.y, node)
      : linePath({ from: node.column, to: arrow.column }, node.y, end, node),
  );
  // The head points away from the node: up at the top of the row, down at the bottom.
  const back = up ? end + ARROWHEAD : end - ARROWHEAD;
  const head = document.createElementNS(SVG, "polyline");
  head.setAttribute("points", `${x - ARROWHEAD},${back} ${x},${end} ${x + ARROWHEAD},${back}`);
  group.append(shaft, head);
  return group;
}

/** An empty group of `className` that leads to the commit of `arrow` on a click, and says so in `label`. */
function arrowLink(arrow: GraphArrow, className: string, label: string): SVGGElement {
  const group = document.createElementNS(SVG, "g") as SVGGElement;
  group.classList.add(className);
  group.dataset.target = arrow.target;
  // As an attribute, which gikli's tooltip reads, and not as an SVG title, which the system would show.
  group.setAttribute("title", label);
  return group;
}

/**
 * What takes a click on the head of `arrow`, over the square of the merge its row has at `node`, which would take it otherwise:
 * it paints nothing, and goes where the arrow goes.
 */
function arrowTipView(arrow: GraphArrow, node: NodePlace, end: number, label: string): SVGElement {
  const group = arrowLink(arrow, "log-arrow-tip", label);
  const tip = document.createElementNS(SVG, "rect");
  tip.setAttribute("x", String(laneCenter(arrow.column) - ARROWHEAD));
  tip.setAttribute("y", String(end < node.y ? end - ARROW_GAP : end - ARROWHEAD));
  tip.setAttribute("width", String(2 * ARROWHEAD));
  tip.setAttribute("height", String(ARROWHEAD + ARROW_GAP));
  group.append(tip);
  return group;
}

/**
 * The mark of a history cut at `node`: a short line down from its station, which reaches `reach` below the node, that ends in a
 * cross stroke, where the parents the Repository lacks would be.
 */
function cutView(node: NodePlace, reach: number): SVGElement {
  const group = document.createElementNS(SVG, "g");
  group.classList.add("log-cut", laneColor(node.column));
  group.dataset.testid = "log-history-cut-mark";
  group.setAttribute("title", t("logHistoryCutHere"));
  const x = laneCenter(node.column);
  // From under the station, which would hide it, to the foot of the row: the column is free below a cut.
  const start = node.y + reach;
  const end = ROW_HEIGHT - 1;
  const stub = document.createElementNS(SVG, "line");
  stub.setAttribute("x1", String(x));
  stub.setAttribute("y1", String(start));
  stub.setAttribute("x2", String(x));
  stub.setAttribute("y2", String(end));
  const cross = document.createElementNS(SVG, "polyline");
  cross.setAttribute("points", `${x - ARROWHEAD},${end + 1} ${x + ARROWHEAD},${end - 1}`);
  group.append(stub, cross);
  return group;
}

function laneColor(column: number): string {
  return `log-lane-${(column % LANE_COLORS) + 1}`;
}
