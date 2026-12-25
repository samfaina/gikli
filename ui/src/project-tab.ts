// The views of one open Project, with everything they hold: its changes, its log, its diff and their edits, its stashes, its
// dialogs, its status area, its notifications under the header of the view in view, and the long operations running in its
// Repositories above its status area. In a Project of several Repositories they show one at a time, the one the Repository
// selector left of the view title chose. Each Project tab has state and markup of its own, so the window holds several side by side
// and shows one at a time; the window gives each the events from the core that are about it.

import {
  actOnNotification,
  capabilities,
  cherryPick,
  createChangelist,
  deleteChangelist,
  dismissNotification,
  fetchAll,
  formatVersion,
  operationInProgress,
  readChanges,
  renameChangelist,
  revertCommits,
  setActiveChangelist,
  setChangeGrouping,
  setChangelistComment,
  setShowIgnoredFiles,
  settings,
  stageAll,
  stageTracked,
  takeOperationAction,
  undoCommit,
  unwatchChanges,
  watchChanges,
  type Capability,
  type Change,
  type ChangeSet,
  type CoreEvent,
  type LongOperation,
  type RunningOperation,
  type Notification,
  type NotificationAction,
  type OperationAction,
  type OperationInProgress,
  type Project,
  type Repository,
} from "./core";
import { createAbortOperationDialog } from "./abort-operation-dialog";
import { createBlockedCheckoutDialog } from "./blocked-checkout-dialog";
import { createBlockedMergeDialog } from "./blocked-merge-dialog";
import { createBranchSelector } from "./branch-selector";
import { createChangeSelection } from "./change-selection";
import {
  changeDetails,
  changeList,
  changelistForm,
  focusChangeRow,
  focusTick,
  showTicks,
  tickFocus,
  STATUS_LABELS,
  type ChangelistActions,
} from "./changes-list";
import { createCommitPanel } from "./commit-panel";
import { createCommitTicks } from "./commit-ticks";
import { createConflictsDialog } from "./conflicts-dialog";
import { createDeleteBranchesDialog } from "./delete-branches-dialog";
import { createDiffView } from "./diff-view";
import { copyTemplates, line, pathNodes } from "./dom";
import { emptyState } from "./empty-state";
import { NO_REPOSITORY } from "./empty-states";
import { capsule, headerAction, toggleAction } from "./header-actions";
import { icon, iconButton, type IconName } from "./icons";
import { describeError, errorView, errorViewWithButton, type FailureOffer } from "./failures";
import { createFileHistoryView } from "./file-history";
import { createLocalCommitsDialog } from "./local-commits-dialog";
import { SHORT_HASH_LENGTH } from "./log-details";
import { createLogView } from "./log-view";
import { type ProjectView } from "./navigation-bar";
import { createNewBranchDialog } from "./new-branch-dialog";
import { focusOnRedraw } from "./notification-focus";
import { operationBannerView, setBannerBusy } from "./operation-banner";
import { type OperationsHost } from "./operation-in-progress";
import { notificationMessage } from "./notification-text";
import type { PathText } from "./path-wrap";
import { describeOperation, pathInProject, repositoryInProject, type RunningOperations } from "./operations-view";
import { createPullDialog } from "./pull-dialog";
import { createPushDialog } from "./push-dialog";
import { ask, type Question } from "./question-dialog";
import { createRejectedPushDialog } from "./rejected-push-dialog";
import { createRenameBranchDialog } from "./rename-branch-dialog";
import { createRepositorySelector } from "./repository-selector";
import type { RepositoryState } from "./repository-state";
import { createStashDialog } from "./stash-dialog";
import { createStashesView, dropStashQuestion } from "./stashes-view";
import { createStatusArea } from "./status-area";
import { stripHolder, type TabLifecycle } from "./tab-lifecycle";
import { createUnmergedCommitsView } from "./unmerged-commits";
import { createUnstashDialog } from "./unstash-dialog";
import { t, type StringKey } from "./strings";

export interface ProjectTab {
  /** What the tab shows: a Project, where the tab of a clone shows the clone on its way to becoming one. */
  readonly kind: "project";
  /** The folder of the Project it shows. */
  readonly folder: string;
  /** Its views that go in the body of the window, in one element that lays them out as if the window held them. */
  readonly body: HTMLElement;
  /** Its views that go at the foot of the window: its dialogs and its status area, likewise. */
  readonly foot: HTMLElement;
  /** Which of its views it shows, or would show again once the window shows its views. */
  readonly view: ProjectView;
  /**
   * Shows its view `view`: Changes, the Log or the Stashes, each of its Repository in view. Each view stays as the user left it,
   * selection included, while another shows. With null its views give way to one of the window's, as Settings, and stay as
   * they are.
   */
  showView(view: ProjectView | null): void;
  /**
   * Shows its Project again as `project` has it now, as after a Repository was added to it, ignored or removed. `added`, the
   * Repository just added, if any, comes into view.
   */
  show(project: Project, added?: Repository): void;
  /**
   * Applies an event from the core that the window gave it: a notification about its Project, a long operation that finished,
   * files that changed or conflicts left in a Repository. It ignores the ones about another Project's Repositories and
   * notifications.
   */
  handle(event: CoreEvent): void;
  /** Saves what the user edited in its diff, and says whether it could. When it could not, its diff shows why. */
  saveEdits(): Promise<boolean>;
  /** Reads the changes of its Repositories again, as after a setting of what the changes view shows changed. */
  refreshChanges(): void;
  /** Shows its diff again, as after a setting of the diff changed. */
  refreshDiff(): void;
  /**
   * Shows an error above its views. `retry`, if given, runs once the user has done what an explained failure offers; `offer`, if
   * given, comes under the error.
   */
  report(error: unknown, retry?: () => void, offer?: FailureOffer): void;
  /** Whether it shows the Repository at `root`. */
  shows(root: string): boolean;
  /**
   * The root of each Repository registered in its Project as it was last shown, those still valid and those no longer valid: the
   * folders the git commands of the Project run in, besides its own folder.
   */
  readonly repositoryRoots: readonly string[];
  /** What a long operation in one of its Repositories does, naming the Repository only where the Project holds several. */
  describeOperation(operation: LongOperation): PathText;
  /** Whether the foot of the window shows `running` for it: it runs in a Repository the tab shows, and no modal dialog of the tab holds it. */
  showsInFoot(running: RunningOperation): boolean;
  /** What its tab marks: whether its Repositories have uncommitted changes, and whether one has an Operation in progress. */
  readonly state: ProjectState;
  /**
   * Lets go of what it holds, as its tab closes: its file history, the reads of its Log and its Stashes, and the watchers of its
   * Repositories that no other tab shows. Its edits are saved first, with `saveEdits`, and its lifecycle is told it closed before.
   */
  close(): void;
}

/** What the tab of a Project marks about it, as far as its last reads tell. */
export interface ProjectState {
  /** Whether a Repository of the Project has uncommitted changes, ignored files aside. */
  changes: boolean;
  /** Whether a Repository of the Project has an Operation in progress. */
  operationInProgress: boolean;
}

/** What a Project tab starts with, which the window held for it until it was created. */
export interface ProjectTabStart {
  /** The notifications raised about its Project. */
  notifications: Notification[];
  /** What becomes of what its actions, dialogs and events end with as it closes, stays or opens again. */
  lifecycle: TabLifecycle;
  /**
   * Puts its views in the page: `body` where the views of the window's body go, and `foot` where those at its foot go. It is called
   * before anything is drawn in them, so that a screen reader announces what their live regions show from the start.
   */
  place(body: HTMLElement, foot: HTMLElement): void;
  /** It shows another of its views, as when the Log closed with Escape, so the Navigation bar marks it while its tab is in view. */
  viewChanged(view: ProjectView): void;
  /** Whether another tab shows the Repository at `root`: the core watches a Repository once, for every tab that shows it. */
  shownElsewhere(root: string): boolean;
  /** The long operations running, whose progress shows in the line of its modal dialogs and, by their Repositories, in the foot. */
  operations: RunningOperations;
  /** Its {@link ProjectTab.state} may have changed, as after a read of its changes or of its status area. */
  stateChanged(): void;
  /** Its {@link ProjectTab.repositoryRoots} may have changed, as after a Repository was added to its Project, ignored or removed. */
  repositoriesChanged(): void;
}

/** How many Project tabs were created in this page, so the ids of each are its own. */
let created = 0;

/** Creates the views of `project`, with nothing in them from any other Project. */
export function createProjectTab(project: Project, start: ProjectTabStart): ProjectTab {
  created += 1;
  const {
    copies: [bodyCopy, footCopy],
    element,
  } = copyTemplates(`project-tab-${created}-`, "project-tab-body", "project-tab-foot");
  const body = bodyCopy!.firstElementChild as HTMLElement;
  const foot = footCopy!.firstElementChild as HTMLElement;
  start.place(body, foot);
  const folder = project.folder;
  const projectView = element<HTMLElement>("project");
  const logSection = element<HTMLElement>("log");
  const stashesSection = element<HTMLElement>("stashes");
  const fileHistorySection = element<HTMLElement>("file-history");
  const diffSection = element<HTMLElement>("diff");
  const changesActions = element<HTMLElement>("changes-actions");
  element<HTMLElement>("changes-title").textContent = t("changesTitle");
  const notificationsView = element<HTMLElement>("notifications");
  notificationsView.setAttribute("aria-label", t("notificationsTitle"));
  const operationsLine = element<HTMLElement>("operations");
  const operationsAnnouncer = element<HTMLElement>("operations-announcer");

  /** Each view, in an element of its own that also holds what opens over it in its place, as the diff over Changes. */
  const views: Record<ProjectView, HTMLElement> = {
    changes: element<HTMLElement>("changes-view"),
    log: element<HTMLElement>("log-view"),
    stashes: element<HTMLElement>("stashes-view"),
  };

  /** The card that says that the Project has no Repository for a view to show. */
  const noRepositoryCard = (): HTMLElement => {
    const card = document.createElement("div");
    card.className = "no-repository";
    card.append(emptyState(NO_REPOSITORY, "full", "no-repository"));
    return card;
  };

  /**
   * What shows while the Project has no Repository: a card in Changes, and in place of the Log and of the Stashes, which are of a
   * Repository, a header of theirs with no action, where the Repository selector goes, over the same card.
   */
  const noRepository = {
    changes: noRepositoryCard(),
    log: element<HTMLElement>("log-no-repository"),
    stashes: element<HTMLElement>("stashes-no-repository"),
  };
  noRepository.changes.hidden = true;
  noRepository.log.append(noRepositoryCard());
  noRepository.stashes.append(noRepositoryCard());
  element<HTMLElement>("log-no-repository-title").textContent = t("logTitle");
  element<HTMLElement>("stashes-no-repository-title").textContent = t("stashesTitle");

  /** The view in view, or the one that comes back when the window gives its views their place again. */
  let view: ProjectView = "changes";

  /** Whether its views show, or one of the window's, as Settings, has their place. */
  let viewsShown = true;

  /** The root of the Repository the views show, as the user last chose it in the Repository selector of a Project of several. */
  let viewedRoot: string | null = null;

  /** The root of the Repository the Log shows while it is open, and of the one the Stashes show. */
  const openOn: Record<"log" | "stashes", string | null> = { log: null, stashes: null };

  /** The Project as it was last shown. */
  let current = project;

  /**
   * What the actions of its views, its dialogs and its branch selector end with, and the reads its events ask for, go through
   * here: it applies them while the tab is open, holds them while it is closing and drops them once it closed.
   */
  const { lifecycle } = start;
  const { whenOpen } = lifecycle;

  /** The folder of its Project while its tab is open, closing included, and null once it closed: an action does not start then. */
  const shownProject = (): string | null => (lifecycle.isClosed() ? null : folder);

  /** The view the file history was last asked for from: it opens over Changes or over the Log. */
  let fileHistoryOwner: ProjectView = "changes";

  /** The root of the Repository the file history shows, and of the one the push dialog shows, while they are open. */
  const screenOn: Record<"fileHistory" | "push", string | null> = { fileHistory: null, push: null };

  /** What each screen opened over a view hid in its place, which comes back when it closes. */
  const covered = new Map<HTMLElement, HTMLElement[]>();

  /**
   * Shows `screen` over `owner`, the view it was opened from, in place of what that view showed: a screen that finishes
   * opening after the user went to another view waits in its own.
   */
  function cover(screen: HTMLElement, owner: ProjectView): void {
    uncover(screen);
    const over = views[owner];
    // A file history opens over Changes or over the Log, and goes along with the view it opened over.
    if (screen.parentElement !== over) {
      over.append(screen);
    }
    const hidden = [...over.children].filter(
      (shown): shown is HTMLElement =>
        shown instanceof HTMLElement && shown !== screen && !underHeader.includes(shown) && !shown.hidden,
    );
    for (const shown of hidden) {
      shown.hidden = true;
    }
    covered.set(screen, hidden);
    placeNotifications();
  }

  /** Shows again what `screen` hid when it opened. */
  function uncover(screen: HTMLElement): void {
    for (const hidden of covered.get(screen) ?? []) {
      hidden.hidden = false;
    }
    covered.delete(screen);
    placeNotifications();
  }

  /**
   * Puts the notifications under the header of the view in view, or of the screen opened over it, as the diff, or at its top when
   * that screen hides the header and has none of its own, as a file history, with the errors that go with them under them; and the
   * Repository selector left of the title in that header.
   */
  function placeNotifications(): void {
    const container = views[view];
    const header = [...container.querySelectorAll<HTMLElement>(".view-header")].find((found) => shownWithin(found, container));
    if (header !== undefined) {
      if (header.nextElementSibling !== notificationsView) {
        header.after(notificationsView);
      }
      // First in the header, but for the back arrow of a screen opened over a view, which comes before it.
      const back = header.querySelector(":scope > .view-back");
      if ((back === null ? header.firstElementChild : back.nextElementSibling) !== selector.view) {
        selector.close();
        if (back === null) {
          header.prepend(selector.view);
        } else {
          back.after(selector.view);
        }
      }
    } else if (container.firstElementChild !== notificationsView) {
      container.prepend(notificationsView);
    }
    let above = underHeader[0]!;
    for (const below of underHeader.slice(1)) {
      // Moved only when out of place: a live region put in the page again may be read out again.
      if (above.nextElementSibling !== below) {
        above.after(below);
      }
      above = below;
    }
  }

  /** Shows the view in view, and hides the others. */
  function layout(): void {
    for (const [name, container] of Object.entries(views)) {
      container.hidden = !viewsShown || name !== view;
    }
    const none = repositoryInView() === null;
    noRepository.log.hidden = !none;
    noRepository.stashes.hidden = !none;
    placeNotifications();
  }

  /** Whether `section` is open: on screen, or under a screen opened over it. */
  function isOpen(section: HTMLElement): boolean {
    return !section.hidden || [...covered.values()].some((hidden) => hidden.includes(section));
  }

  /** Makes `next` the view in view. The one it leaves stays as it is, for when the user comes back to it. */
  function setView(next: ProjectView): void {
    view = next;
    layout();
    start.viewChanged(next);
  }

  /** The Repository the views show, if the Project has one: the one chosen last, or else its first. */
  function repositoryInView(): Repository | null {
    const repositories = current.repositories.filter((repository) => shownRepositories.has(repository.root));
    return repositories.find((repository) => repository.root === viewedRoot) ?? repositories[0] ?? null;
  }

  /** The root of the Repository in view when the views last showed one. */
  let inViewBefore: string | undefined;

  /**
   * Shows the Repository in view in every view, and hides the others: its changes and its actions in Changes, its status in the
   * Status area, and its Log and its Stashes in place of another's.
   */
  function showRepositoryInView(): void {
    const inView = repositoryInView();
    // Why an action failed goes with the Repository that was in view: under the banner of another it would read as its own.
    if (inView?.root !== inViewBefore) {
      inViewBefore = inView?.root;
      clearActionFailure();
    }
    for (const [root, shown] of shownRepositories) {
      shown.section.hidden = root !== inView?.root;
      shown.actions.hidden = root !== inView?.root;
    }
    noRepository.changes.hidden = inView !== null;
    statusArea.showOnly(inView?.root ?? null);
    showBanner();
    selector.show(current, inView, repositoryStates());
    // A screen opened over a view shows the Repository it was opened on: it closes once another is in view. The diff saves its
    // edits first, and stays with the reason when it cannot.
    const shownRoot = diffView.shownRoot();
    if (shownRoot !== null && shownRoot !== inView?.root && isOpen(diffSection)) {
      void diffView.close();
    }
    if (screenOn.fileHistory !== null && screenOn.fileHistory !== inView?.root) {
      fileHistoryView.close();
    }
    if (screenOn.push !== null && screenOn.push !== inView?.root) {
      pushDialog.close();
    }
    for (const name of ["log", "stashes"] as const) {
      if (openOn[name] === (inView?.root ?? null)) {
        continue;
      }
      // The view in view opens on the Repository now in view, the first one added too; another opens on it once it comes back into view.
      if (inView !== null && view === name) {
        openView(name, inView);
      } else if (openOn[name] === null) {
        continue;
      } else if (name === "log") {
        logView.close();
      } else {
        stashesView.close();
      }
    }
    layout();
  }

  /** Opens the Log or the Stashes on `repository`. */
  function openView(name: "log" | "stashes", repository: Repository): void {
    openOn[name] = repository.root;
    if (name === "log") {
      logView.open(repository);
    } else {
      stashesView.open(repository);
    }
  }

  /** Shows `next`, opening the Log or the Stashes on the Repository in view, or with null hides the views for one of the window's. */
  function showView(next: ProjectView | null): void {
    const back = !viewsShown || view !== next;
    viewsShown = next !== null;
    if (next === null) {
      layout();
      return;
    }
    // The Log or the Stashes open when they are not, as once a Repository joins a Project that had none. Back in view, they are
    // read again with what the user chose in them kept, as git may have moved on meanwhile, as after a commit or outside gikli.
    const repository = repositoryInView();
    const opened = next === "log" ? isOpen(logSection) : next === "stashes" ? isOpen(stashesSection) : false;
    if (repository !== null && !opened && next !== "changes") {
      openView(next, repository);
    }
    // Opening the view already made it the one in view, unless the Project has no Repository to show.
    setView(next);
    if (repository !== null && opened && back) {
      if (next === "log") {
        logView.refreshIfShown(repository);
      } else {
        stashesView.refreshIfShown(repository);
      }
    }
  }

  /**
   * The Repositories of the Project, by root, each with its changes in `section`, its actions for the header of Changes, and the
   * function that reads its changes again. Only the one in view shows.
   */
  const shownRepositories = new Map<string, { repository: Repository; section: HTMLElement; actions: HTMLElement; refresh: () => void }>();

  /** The roots of the Repositories of the Project, as it was last shown. */
  let roots = new Set(project.repositories.map((repository) => repository.root));

  /** Whether each Repository of the Project has uncommitted changes, by root, as its last read of its changes found. */
  const uncommitted = new Map<string, boolean>();

  /** Whether each Repository of the Project has an Operation in progress, by root, as its last read found. */
  const inProgress = new Map<string, boolean>();

  /** The Operation in progress of each Repository of the Project that has one, by root, as its last read found it. */
  const operationsFound = new Map<string, OperationInProgress>();

  /**
   * The banner of the Operation in progress of the Repository in view, if it has one, and what it was drawn from: it is drawn
   * again only when that changes, so the focus a button holds, and the state of its buttons, stay while the reads find the same.
   */
  let banner: { drawnFrom: string; view: HTMLElement } | null = null;

  /** How many actions on an operation are being taken: while any is, every button of the banner waits, in the banner drawn again too. */
  let taking = 0;

  /** Whether the focus was in the banner when the action being taken started: it goes past the notifications if the banner goes. */
  let focusWasInBanner = false;

  /** What happens in each Repository of the Project, by root, as its last reads and the long operations running tell. */
  function repositoryStates(): Map<string, RepositoryState> {
    return new Map(
      current.repositories.map(({ root }) => [
        root,
        {
          running: start.operations.visibleIn((running) => running === root).length > 0,
          operationInProgress: inProgress.get(root) === true,
          changes: uncommitted.get(root) === true,
        },
      ]),
    );
  }

  /** Notes what the last read of the Repository at `root` found in `found`, and tells the window when that changes. */
  function note(found: Map<string, boolean>, root: string, value: boolean): void {
    if (roots.has(root) && found.get(root) !== value) {
      found.set(root, value);
      selector.update(repositoryStates());
      start.stateChanged();
    }
  }

  /** The notifications raised about this Project, by id. */
  const shownNotifications = new Map<number, Notification>(start.notifications.map((notification) => [notification.id, notification]));

  const diffView = createDiffView(element, {
    errorView,
    errorViewWithButton,
    opened: () => cover(diffSection, "changes"),
    closed: (path) => {
      uncover(diffSection);
      focusChangeRow(projectView, path);
    },
  });

  /** What shows the operations half done in the Repositories of this Project: the status area and the branch selector name them. */
  const operationsHost: OperationsHost = {
    read: async (repository) => {
      const operation = await operationInProgress(folder, repository);
      // A Repository that left the Project meanwhile holds nothing here.
      if (roots.has(repository.root)) {
        note(inProgress, repository.root, operation !== null);
        if (operation === null) {
          operationsFound.delete(repository.root);
        } else {
          operationsFound.set(repository.root, operation);
        }
        // A question about an operation that ended closes, and aborts nothing.
        abortDialog.follow(repository, operation);
        showBanner();
      }
      return operation;
    },
  };

  /** Takes `action`, any but Resolve, on the operation half done in `repository`, and reports its failure. */
  async function takeOperation(repository: Repository, action: OperationAction): Promise<void> {
    focusWasInBanner = banner?.view.contains(document.activeElement) === true;
    taking++;
    clearActionFailure();
    if (banner !== null) {
      setBannerBusy(banner.view, true);
    }
    let failure: { error: unknown } | null = null;
    try {
      await takeOperationAction(folder, repository, action);
    } catch (error) {
      failure = { error };
    }
    try {
      // While the tab is closing, the buttons of the operation stay disabled until it stays or closes.
      await new Promise<void>((done) =>
        whenOpen(() => {
          try {
            if (failure !== null) {
              showActionFailure(failure.error);
            }
            // An action that failed may still have moved HEAD, as when a hook after a commit fails.
            headMoved(repository);
          } finally {
            done();
          }
        }, done),
      );
    } finally {
      taking--;
      if (banner !== null) {
        setBannerBusy(banner.view, taking > 0);
      }
    }
  }

  /** The question Abort asks first, for every kind of operation. */
  const abortDialog = createAbortOperationDialog(element);

  /**
   * Draws the banner of the Operation in progress of the Repository in view, or takes it away when it has none: it is a state, not
   * news, and goes when the operation is over, whoever ended it. It shows in every view, with the notifications.
   */
  function showBanner(): void {
    const inView = repositoryInView();
    const operation = inView === null ? null : (operationsFound.get(inView.root) ?? null);
    // The focus an action started in the banner counts until the read after it, once no action is being taken.
    const startedInBanner = focusWasInBanner;
    if (taking === 0) {
      focusWasInBanner = false;
    }
    if (inView === null || operation === null) {
      if (banner !== null) {
        const held = banner.view.contains(document.activeElement) || startedInBanner;
        banner = null;
        showNotifications();
        // The banner went with the focus in it: it goes where Tab goes after the notifications, as when one of them goes.
        if (held) {
          focusPastNotifications();
        }
      }
      return;
    }
    const named = repositoryInProject(folder, shownRepositories.size, inView.root);
    const drawnFrom = JSON.stringify([inView.root, operation, named]);
    if (banner?.drawnFrom === drawnFrom) {
      return;
    }
    // The control that had the focus keeps it in the banner drawn again, or the first one when its action is gone.
    const held = banner?.view.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const confirmAbort = async (): Promise<boolean> => {
      const confirmed = await abortDialog.ask(inView, operation, named);
      // The dialog gives the focus back to the Abort that opened it, which a banner drawn again meanwhile took out of the page.
      if (!confirmed && (document.activeElement === null || document.activeElement === document.body)) {
        banner?.view.querySelector<HTMLElement>('[data-action="abort"]')?.focus();
      }
      return confirmed;
    };
    banner = {
      drawnFrom,
      view: operationBannerView(operation, named, {
        resolve: () => {
          clearActionFailure();
          conflictsDialog.open(inView);
        },
        take: (action) => takeOperation(inView, action),
        confirmAbort,
      }),
    };
    if (taking > 0) {
      setBannerBusy(banner.view, true);
    }
    showNotifications();
    if (held !== null) {
      const buttons = [...banner.view.querySelectorAll<HTMLElement>('[data-testid="operation-banner-action"]')];
      (buttons.find((button) => button.dataset.action === held.dataset.action) ?? buttons[0])?.focus();
    }
  }

  const statusArea = createStatusArea(element, describeError, (repository) => branchSelector.toggle(repository), operationsHost);

  /**
   * Why the last action of the banner or of a notification failed, if it did, under the notifications of the view in view: they
   * show in every view, so what they end with does too.
   */
  const actionErrors = document.createElement("div");
  actionErrors.className = "view-messages action-messages";
  actionErrors.dataset.testid = "action-messages";
  actionErrors.setAttribute("role", "alert");

  /**
   * Takes away why an action of the banner or of a notification failed. The next one does so as it starts, not as it ends: one that
   * ends late takes nothing of a newer failure away.
   */
  function clearActionFailure(): void {
    actionErrors.replaceChildren();
  }

  /** Shows why an action of the banner or of a notification failed, in place of any failure shown. */
  function showActionFailure(error: unknown): void {
    actionErrors.replaceChildren(errorView(error));
    // One that scrolled keeps its place otherwise, and would hide the start of the next.
    actionErrors.scrollTop = 0;
  }

  /** The error of the last choice in the Repository selector that failed, under the notifications of the view in view. */
  const selectorErrors = document.createElement("div");
  selectorErrors.className = "selector-errors";
  selectorErrors.setAttribute("role", "alert");

  /** What goes under the header of the view in view, in the order it shows: the banners, then the errors that go with them. */
  const underHeader = [notificationsView, actionErrors, selectorErrors];

  const selector = createRepositorySelector({
    chosen: (repository) => {
      selectorErrors.replaceChildren();
      viewedRoot = repository.root;
      showRepositoryInView();
    },
    // A Repository the user adds comes into view.
    changed: (changed, added) =>
      whenOpen(() => {
        selectorErrors.replaceChildren();
        show(changed, added ?? undefined);
      }),
    report: (error) => whenOpen(() => selectorErrors.replaceChildren(errorView(error))),
  });

  // The selector marks a Repository where a long operation starts or ends, as the tab marks the Project.
  const stopFollowingOperations = start.operations.onChange(() => selector.update(repositoryStates()));

  /** The options of the changes view, a capsule of toggles, the last of its header. It shows once they are read. */
  const options = capsule();
  options.hidden = true;

  const logView = createLogView(element, {
    errorView,
    whenOpen,
    readAgain: (repository, read) => lifecycle.read(repository.root, "log", read),
    project: shownProject,
    opened: () => setView("log"),
    // As when it closes with Escape, or after a revert, whose commit waits in Changes.
    closed: () => {
      openOn.log = null;
      if (view === "log") {
        setView("changes");
      }
    },
    showFileHistory: (repository, path) => {
      fileHistoryOwner = "log";
      openFileHistory(repository, path);
    },
    newBranch: (repository, base, baseName) => newBranchDialog.open(repository, base, baseName),
    headMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
    renameBranch: (repository, name) => renameBranchDialog.open(repository, name),
    deleteBranches: (repository, ticked) => deleteBranchesDialog.open(repository, ticked),
    undoCommit: async (repository, commit) => {
      try {
        await undoCommit(folder, repository, commit);
      } finally {
        // The branch moved, or nothing did: reading again shows which.
        headMoved(repository);
      }
    },
    cherryPick: async (repository, commits) => {
      try {
        // One that stops on a conflict opens the conflicts dialog, and the status area offers to go on or abort.
        await cherryPick(folder, repository, commits);
      } finally {
        // A cherry-pick that failed may still have picked the commits before the one it failed on.
        headMoved(repository);
      }
    },
    revertCommits: async (repository, commits) => {
      // The inverse of the first one waits in the working tree for the commit panel, beside the changes, which reads it from there:
      // one that stops on a conflict opens the conflicts dialog too.
      await revertCommits(repository, commits);
      whenOpen(() => {
        logView.close();
        headMoved(repository);
      });
    },
  });

  const branchSelector = createBranchSelector(element, {
    errorView,
    whenOpen,
    project: shownProject,
    newBranch: (repository) => newBranchDialog.open(repository, { kind: "head" }, "HEAD"),
    headMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
    mergeBlocked: (repository, branch, blocked) => blockedMergeDialog.open(repository, branch, blocked),
    localCommitsWouldBeLost: (repository, lost) => localCommitsDialog.open(repository, lost),
    operations: operationsHost,
  });

  const localCommitsDialog = createLocalCommitsDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    headMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
  });

  const newBranchDialog = createNewBranchDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    branchesMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
  });

  const blockedCheckoutDialog = createBlockedCheckoutDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    headMoved: (repository) => headMoved(repository),
  });

  const blockedMergeDialog = createBlockedMergeDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    headMoved: (repository) => headMoved(repository),
  });

  const pullDialog = createPullDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    branchesMoved: (repository) => headMoved(repository),
  });

  const renameBranchDialog = createRenameBranchDialog(element, {
    errorView,
    whenOpen,
    branchesMoved: (repository) => headMoved(repository),
  });

  const deleteBranchesDialog = createDeleteBranchesDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    branchesMoved: (repository) => headMoved(repository),
  });

  const unmergedCommitsView = createUnmergedCommitsView(element);

  const conflictsDialog = createConflictsDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    conflictsChanged: (repository) => headMoved(repository),
  });

  /** Reads the status area of the Repository at `root` again, as {@link TabLifecycle.read} says when. */
  function readStatus(root: string): void {
    lifecycle.read(root, "status", () => statusArea.refresh(root));
  }

  /** Reads the changes of the Repository at `root` again. */
  function readChangesOf(root: string): void {
    lifecycle.read(root, "changes", () => shownRepositories.get(root)?.refresh());
  }

  /** Reads the stashes of `repository` again, when the Stashes show it. */
  function readStashes(repository: Repository): void {
    lifecycle.read(repository.root, "stashes", () => stashesView.refreshIfShown(repository));
  }

  /**
   * HEAD of `repository` moved, or its branches changed: the status area, its changes and the log, when it shows it, are read
   * again at once, without waiting for the watcher.
   */
  function headMoved(repository: Repository): void {
    readStatus(repository.root);
    readChangesOf(repository.root);
    lifecycle.read(repository.root, "log", () => logView.refreshIfShown(repository));
  }

  const fileHistoryView = createFileHistoryView(element, {
    errorView,
    opened: () => cover(fileHistorySection, fileHistoryOwner),
    closed: () => {
      screenOn.fileHistory = null;
      uncover(fileHistorySection);
    },
  });

  /** Opens the history of the file at `path` in `repository`. */
  function openFileHistory(repository: Repository, path: string): void {
    screenOn.fileHistory = repository.root;
    fileHistoryView.open(repository, path);
  }

  /** Opens the push dialog on `repository`. */
  function openPushDialog(repository: Repository): void {
    screenOn.push = repository.root;
    pushDialog.open(repository);
  }

  const stashesView = createStashesView(element, {
    errorView,
    whenOpen,
    readAgain: (repository, read) => lifecycle.read(repository.root, "stashes", read),
    opened: () => setView("stashes"),
    // As when it closes with Escape.
    closed: () => {
      openOn.stashes = null;
      if (view === "stashes") {
        setView("changes");
      }
    },
    newStash: (repository) => openStashDialog(repository),
    unstash: (repository, stash) => unstashDialog.open(repository, stash),
  });

  const unstashDialog = createUnstashDialog(element, {
    errorView,
    whenOpen,
    project: shownProject,
    unstashed: (repository) => {
      // A branch from a stash moves HEAD, and any unstash changes the files and the stashes.
      headMoved(repository);
      readStashes(repository);
    },
  });

  const stashDialog = createStashDialog(element, {
    errorView,
    whenOpen,
    stashed: (repository) => {
      readChangesOf(repository.root);
      readStashes(repository);
    },
  });

  /** Opens the stash dialog on `repository`, offering every Repository the tab shows. */
  function openStashDialog(repository: Repository): void {
    stashDialog.open(
      repository,
      current.repositories.filter((shown) => shownRepositories.has(shown.root)),
      folder,
    );
  }

  const rejectedPushDialog = createRejectedPushDialog(element, {
    errorView,
    whenOpen,
    branchesMoved: (repository) => headMoved(repository),
  });

  const pushDialog = createPushDialog(element, {
    errorView,
    whenOpen,
    pushRejected: (repository, target, tags, pushed) => rejectedPushDialog.open(repository, target, tags, pushed),
    closed: () => {
      screenOn.push = null;
    },
    branchesMoved: (repository) => readStatus(repository.root),
  });

  show(project);
  layout();
  /** Whether a modal dialog of the tab is open, which holds the line of the long operations: everything behind it is out of reach. */
  let lineInDialog = false;
  const operationsSlot = start.operations.showSlot(operationsLine, operationsAnnouncer, [
    {
      testid: "operations",
      label: t("operationsTitle"),
      shows: ({ operation }) => lineInDialog && operation.kind !== "clone" && shownRepositories.has(operation.repository.root),
      describe: describeRunning,
    },
  ]);
  const stopFollowingModals = followModals();

  /**
   * Keeps the line of the long operations where the user can reach it: in the modal dialog of the tab opened last while one shows,
   * above its actions, whether or not an operation runs, as everything behind a modal dialog is out of reach, so that the operation
   * a dialog's action runs shows its progress and its Cancel there; and parked, with nothing in it, once none shows, as the foot of
   * the window shows the tab's operations then. What says its changes to screen readers goes with it. Returns what stops it, as
   * when the tab closes.
   */
  function followModals(): () => void {
    const home = operationsLine.nextElementSibling;
    /** Which of the modal dialogs of the tab holds the line. */
    const holder = stripHolder<HTMLDialogElement>();
    const place = (): void => {
      const card = holder.holder()?.querySelector<HTMLElement>(".modal-dialog");
      const inDialog = card !== undefined && card !== null;
      if (!inDialog) {
        if (operationsLine.nextElementSibling !== home) {
          foot.insertBefore(operationsLine, home);
        }
      } else {
        const actions = [...card.children].find((child) => child.classList.contains("modal-actions")) ?? null;
        if (operationsLine.parentElement !== card || operationsLine.nextElementSibling !== actions) {
          card.insertBefore(operationsLine, actions);
        }
      }
      if (operationsLine.previousElementSibling !== operationsAnnouncer) {
        operationsLine.before(operationsAnnouncer);
      }
      if (inDialog !== lineInDialog) {
        lineInDialog = inDialog;
        operationsLine.hidden = !inDialog;
        // The foot shows the tab's operations while no dialog holds them, and the line while one does.
        start.operations.refresh();
      }
    };
    const observer = new MutationObserver((records) => {
      for (const { target } of records) {
        if (!(target instanceof HTMLDialogElement) || !target.classList.contains("modal")) {
          continue;
        }
        holder.changed(target, target.open);
      }
      place();
    });
    for (const part of [body, foot]) {
      observer.observe(part, { attributes: true, attributeFilter: ["open"], subtree: true });
    }
    return () => observer.disconnect();
  }

  /** What `operation` does, naming its Repository only where the Project holds several. */
  function describeRunning(operation: LongOperation): PathText {
    return describeOperation(
      operation,
      operation.kind === "clone" ? null : repositoryInProject(folder, shownRepositories.size, operation.repository.root),
    );
  }

  /** What `notification` says, naming its Repository only where the Project holds several, as the strip of operations does. */
  function describeNotification(notification: Notification): PathText {
    const repository = repositoryInProject(folder, shownRepositories.size, notification.kind.repository.root);
    const { key, values } = notificationMessage(notification, repository, SHORT_HASH_LENGTH);
    return { text: t(key, values), paths: repository === null ? [] : [repository] };
  }

  return {
    kind: "project",
    folder,
    body,
    foot,
    get view() {
      return view;
    },
    showView,
    show,
    handle,
    saveEdits: () => diffView.saveEdits(),
    refreshChanges: () => {
      // A setting of what the changes view shows changed: its options show it too.
      void showViewOptions();
      readEveryChanges();
    },
    refreshDiff: () => {
      const root = diffView.shownRoot();
      if (root !== null) {
        readDiff(root);
      }
    },
    report,
    shows: (root) => shownRepositories.has(root),
    describeOperation: describeRunning,
    showsInFoot: ({ operation }) => !lineInDialog && operation.kind !== "clone" && shownRepositories.has(operation.repository.root),
    get repositoryRoots() {
      return [...current.repositories, ...current.invalidRepositories].map(({ root }) => root);
    },
    get state() {
      return {
        changes: [...uncommitted.values()].some(Boolean),
        operationInProgress: [...inProgress.values()].some(Boolean),
      };
    },
    close,
  };

  function readEveryChanges(): void {
    for (const root of shownRepositories.keys()) {
      readChangesOf(root);
    }
  }

  /** Reads again the file the diff shows, when it is one of the Repository at `root`. */
  function readDiff(root: string): void {
    lifecycle.read(root, "diff", () => {
      if (diffView.shownRoot() === root) {
        void diffView.refresh();
      }
    });
  }

  function close(): void {
    // Each dialog and popup closes as if the user closed it: the core hears of the conflicts dialog, and pending reads and timers
    // stop. A dialog whose action is running stays until it ends, as when the user closes it; the local commits, blocked checkout,
    // blocked merge and rejected push dialogs then leave the tab alone, as their tab tells them it closed. The branch selector and the other
    // dialogs close at once, and what their action ends with is dropped, as the lifecycle of a closed tab says.
    for (const dialog of [
      branchSelector,
      unmergedCommitsView,
      localCommitsDialog,
      newBranchDialog,
      blockedCheckoutDialog,
      blockedMergeDialog,
      pullDialog,
      renameBranchDialog,
      deleteBranchesDialog,
      conflictsDialog,
      abortDialog,
      unstashDialog,
      stashDialog,
      rejectedPushDialog,
      pushDialog,
    ]) {
      dialog.close();
    }
    fileHistoryView.close();
    logView.close();
    stashesView.close();
    operationsSlot.stop();
    stopFollowingOperations();
    stopFollowingModals();
    for (const { repository } of shownRepositories.values()) {
      if (!start.shownElsewhere(repository.root)) {
        void unwatchChanges(repository);
      }
    }
    shownRepositories.clear();
  }

  function handle(event: CoreEvent): void {
    switch (event.event) {
      case "notificationRaised":
        if (event.payload.project === folder) {
          shownNotifications.set(event.payload.id, event.payload);
          showNotifications();
        }
        break;
      case "notificationChanged":
        if (shownNotifications.has(event.payload.id)) {
          shownNotifications.set(event.payload.id, event.payload);
          showNotifications();
        }
        break;
      case "notificationRemoved":
        if (shownNotifications.delete(event.payload.id)) {
          showNotifications();
        }
        break;
      // While its tab is closing, what these ask for waits to see whether the tab stays, as what its actions end with does: the
      // operations cancelled to close it finish then. The reads are merged, so that each view is read once when it stays.
      case "operationFinished":
        // A fetch, a commit or a clone can move a branch or its upstream.
        for (const root of shownRepositories.keys()) {
          readStatus(root);
        }
        break;
      case "filesChanged": {
        const { repository } = event.payload;
        if (shownRepositories.has(repository.root)) {
          readChangesOf(repository.root);
          readStatus(repository.root);
          readStashes(repository);
          readDiff(repository.root);
        }
        break;
      }
      case "conflictsLeft": {
        const { repository } = event.payload;
        whenOpen(() => {
          if (shownRepositories.has(repository.root)) {
            conflictsDialog.open(repository);
          }
        });
        break;
      }
    }
  }

  function report(error: unknown, retry?: () => void, offer?: FailureOffer): void {
    projectView.prepend(errorView(error, retry, offer));
  }

  /**
   * Shows `project`: the changes of its Repository in view, with the Repository selector offering the others, those gikli found
   * in its folder, those no longer valid and those ignored.
   */
  function show(project: Project, added?: Repository): void {
    current = project;
    if (added !== undefined) {
      viewedRoot = added.root;
    }
    // A Repository that leaves the Project, removed or ignored, is no longer watched, unless another tab shows it.
    const shownRoots = new Set(project.repositories.map((repository) => repository.root));
    for (const [root, shown] of shownRepositories) {
      if (!shownRoots.has(root)) {
        if (!start.shownElsewhere(root)) {
          void unwatchChanges(shown.repository);
        }
        shownRepositories.delete(root);
      }
    }
    roots = shownRoots;
    for (const found of [uncommitted, inProgress]) {
      for (const root of found.keys()) {
        if (!roots.has(root)) {
          found.delete(root);
        }
      }
    }
    for (const root of operationsFound.keys()) {
      if (!roots.has(root)) {
        operationsFound.delete(root);
      }
    }
    // The Repositories that stay keep their changes as the user left them, what they were typing included.
    for (const repository of project.repositories) {
      if (!shownRepositories.has(repository.root)) {
        repositoryView(repository);
      }
    }
    const shown = project.repositories.map((repository) => shownRepositories.get(repository.root)!);
    projectView.replaceChildren(
      noRepository.changes,
      ...shown.map(({ section }) => section),
    );
    // The options of the view end its header, after the actions of the Repository in view; they are read again, as another tab
    // may have changed them.
    changesActions.replaceChildren(...shown.map(({ actions }) => actions), options);
    void showViewOptions();
    statusArea.show(project.repositories, repositoryInView()?.root ?? null);
    showRepositoryInView();
    // The strip of the long operations shows those of the Repositories shown now, each named as their count asks, and the tab
    // marks what happens in them: only now does the tab show them all again.
    start.operations.refresh();
    // The notifications name their Repository the same way, so they are drawn again as the count of Repositories changes.
    showNotifications();
    start.stateChanged();
    // The Operation Log, narrowed to this Project, shows the commands of its Repositories as they are now.
    start.repositoriesChanged();
  }

  /** Fills `options` with the options of the changes view: grouping by folder and showing ignored files. */
  async function showViewOptions(): Promise<void> {
    const saved = await settings();
    options.replaceChildren(
      settingToggle("group-by-folder", "folder-tree", t("groupByFolder"), saved.changeGrouping === "folder", (on) =>
        setChangeGrouping(on ? "folder" : "flat"),
      ),
      settingToggle("show-ignored-files", "eye", t("showIgnoredFiles"), saved.showIgnoredFiles, (on) => setShowIgnoredFiles(on)),
    );
    options.hidden = false;
  }

  /**
   * A toggle for a setting of the changes view: pressed, it saves the setting turned on with `save`, then reads every shown
   * Repository's changes again. It shows the new state once it is saved, and says why it could not be if it was not.
   */
  function settingToggle(
    testId: string,
    symbol: IconName,
    name: string,
    on: boolean,
    save: (on: boolean) => Promise<unknown>,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.testid = testId;
    const show = toggleAction(button, symbol, name, on);
    button.addEventListener("click", async () => {
      const turnedOn = button.getAttribute("aria-pressed") !== "true";
      button.disabled = true;
      let failure: { error: unknown } | null = null;
      try {
        await save(turnedOn);
      } catch (error) {
        failure = { error };
      }
      whenOpen(() => {
        button.disabled = false;
        if (failure === null) {
          show(turnedOn);
          readEveryChanges();
        } else {
          projectView.prepend(errorView(failure.error));
        }
      });
    });
    return button;
  }

  /**
   * Makes the view of `repository` in Changes, which shows while it is the Repository in view: its root and its uncommitted
   * changes, with its actions for the header of Changes.
   */
  function repositoryView(repository: Repository): void {
    const section = document.createElement("section");
    section.className = "repository";
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.dataset.testid = "refresh-changes";
    headerAction(refresh, "refresh-cw", t("refreshChanges"));
    const stashButton = document.createElement("button");
    stashButton.type = "button";
    stashButton.dataset.testid = "open-stash";
    headerAction(stashButton, "archive", t("stashOpen"));
    stashButton.addEventListener("click", () => openStashDialog(repository));
    const fetchButton = document.createElement("button");
    fetchButton.type = "button";
    fetchButton.dataset.testid = "fetch-all";
    headerAction(fetchButton, "cloud-download", t("fetchAllRemotes"), {
      title: t("fetchAllRemotesTitle", { repository: pathInProject(folder, repository.root) }),
    });
    fetchButton.addEventListener("click", async () => {
      fetchButton.disabled = true;
      let failure: { error: unknown } | null = null;
      try {
        await fetchAll(repository);
      } catch (error) {
        failure = { error };
      }
      whenOpen(() => {
        fetchButton.disabled = false;
        if (failure !== null) {
          changes.prepend(errorView(failure.error));
          drawnChanges = null;
        }
        readStatus(repository.root);
      });
    });
    const pushButton = document.createElement("button");
    pushButton.type = "button";
    pushButton.dataset.testid = "open-push";
    headerAction(pushButton, "arrow-up-from-line", t("pushOpen"));
    pushButton.addEventListener("click", () => openPushDialog(repository));
    const pullButton = document.createElement("button");
    pullButton.type = "button";
    pullButton.dataset.testid = "open-pull";
    headerAction(pullButton, "arrow-down-to-line", t("pullOpen"));
    pullButton.addEventListener("click", () => pullDialog.open(repository));
    // Outside the rows, which are drawn again on every read: what the user is typing stays.
    const form = changelistForm(() => readChangesOf(repository.root), lifecycle);
    const changes = document.createElement("div");
    changes.dataset.testid = "changes";
    // What the rows show. Rows drawn again under the mouse lose the click or the drag that started on
    // them, so a read that finds the same leaves them alone. null when something else is on show.
    let drawnChanges: string | null = null;
    const runChangelistAction = async (action: () => Promise<unknown>): Promise<void> => {
      let failure: { error: unknown } | null = null;
      try {
        await action();
      } catch (error) {
        failure = { error };
      }
      whenOpen(() => {
        if (failure === null) {
          readChangesOf(repository.root);
        } else {
          changes.prepend(errorView(failure.error));
          drawnChanges = null;
        }
      });
    };
    const describeChange = (change: Change): string => [t(STATUS_LABELS[change.status]), ...changeDetails(change)].join(" · ");
    const selection = createChangeSelection({
      repository,
      changes,
      run: (action) => void runChangelistAction(action),
      changed: () => readChangesOf(repository.root),
      whenOpen,
      describeError,
      describeChange,
      showFileHistory: (path) => {
        fileHistoryOwner = "changes";
        openFileHistory(repository, path);
      },
    });
    // Which files the commit takes, ticked in the rows and read by the panel.
    const ticks = createCommitTicks();
    const commitPanel = createCommitPanel({
      repository,
      ticks,
      ticksChanged: () => showTicks(changes, ticks),
      project: () => folder,
      whenOpen,
      describeChange,
      committed: () => readChangesOf(repository.root),
      openPushDialog: () => openPushDialog(repository),
      pushRejected: (target, pushed) => rejectedPushDialog.open(repository, target, "none", pushed),
      branchesMoved: () => readStatus(repository.root),
      errorView,
    });
    const newChangelist = document.createElement("button");
    newChangelist.type = "button";
    newChangelist.dataset.testid = "new-changelist";
    headerAction(newChangelist, "plus", t("newChangelist"));
    newChangelist.addEventListener("click", () =>
      form.open({
        title: t("changelistFormNewTitle"),
        submit: t("changelistFormCreate"),
        name: "",
        description: "",
        comment: null,
        save: ({ name, description }) => createChangelist(repository, name, description),
      }),
    );
    // Remote, then local: the capsules of the Repository in view, before the view's own.
    const headerActions = document.createElement("div");
    headerActions.className = "repository-actions";
    headerActions.append(capsule(fetchButton, pullButton, pushButton), capsule(stashButton, newChangelist, refresh));
    const watching = document.createElement("div");
    const features = document.createElement("div");
    // The changes as a card, and the commit panel as a card beside it.
    const changesColumn = document.createElement("div");
    changesColumn.className = "changes-column";
    const root = line("repository-root", t("repositoryRoot", { root: repository.root }));
    root.title = repository.root;
    changesColumn.append(form.view, selection.form, selection.rollbackForm, selection.menu, root, watching, changes, features);
    const body = document.createElement("div");
    body.className = "repository-body";
    body.append(changesColumn, commitPanel.view, ...commitPanel.dialogs);
    section.append(body);
    void showUnavailableFeatures(repository, features);

    const actions: ChangelistActions = {
      setActive: (list) => void runChangelistAction(() => setActiveChangelist(repository, list.id)),
      delete: (list) => void runChangelistAction(() => deleteChangelist(repository, list.id)),
      rename: (list) =>
        form.open({
          title: t("changelistFormRenameTitle", { name: list.name }),
          submit: t("changelistFormRename"),
          name: list.name,
          description: null,
          comment: null,
          save: ({ name }) => renameChangelist(repository, list.id, name),
        }),
      comment: (list) =>
        form.open({
          title: t("changelistFormCommentTitle", { name: list.name }),
          submit: t("changelistFormSaveComment"),
          name: null,
          description: null,
          comment: list.comment ?? "",
          save: ({ comment }) => setChangelistComment(repository, list.id, comment),
        }),
      stageAll: () => void runChangelistAction(() => stageAll(repository)),
      stageTracked: () => void runChangelistAction(() => stageTracked(repository)),
      openDiff: (path, side) => void diffView.open(repository, path, side),
      resolveConflicts: () => conflictsDialog.open(repository),
      ticks,
      ticked: () => commitPanel.ticked(),
    };
    // One read at a time: a request while one runs reads once more when it ends, so requests from
    // the watcher and the button never pile up.
    let reading = false;
    let readAgain = false;
    const refreshChanges = async (): Promise<void> => {
      if (reading) {
        readAgain = true;
        return;
      }
      reading = true;
      refresh.disabled = true;
      try {
        do {
          readAgain = false;
          try {
            const changeSet = await readChanges(repository);
            note(uncommitted, repository.root, hasUncommittedChanges(changeSet));
            const found = JSON.stringify(changeSet);
            if (found !== drawnChanges) {
              // The row, or the box of a folder or a group, the user was on stays theirs when the rows are drawn again.
              const focusedBox = changes.contains(document.activeElement) ? tickFocus(document.activeElement as HTMLElement) : null;
              const focused = changes.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.path : undefined;
              ticks.drawn(changeSet);
              changes.replaceChildren(changeList(changeSet, actions));
              showTicks(changes, ticks);
              // Changelists are not what Staging mode shows, so there is nothing to add one to.
              newChangelist.hidden = changeSet.staging !== null;
              selection.drawn(changeSet);
              commitPanel.drawn(changeSet);
              drawnChanges = found;
              if (focusedBox !== null) {
                focusTick(changes, focusedBox);
              } else if (focused !== undefined) {
                focusChangeRow(changes, focused);
              }
            }
          } catch (error) {
            changes.replaceChildren(errorView(error, () => void refreshChanges()));
            drawnChanges = null;
          }
        } while (readAgain);
      } finally {
        reading = false;
        refresh.disabled = false;
      }
    };
    shownRepositories.set(repository.root, { repository, section, actions: headerActions, refresh: () => void refreshChanges() });
    refresh.addEventListener("click", () => void refreshChanges());
    changes.replaceChildren(line("message", t("readingChanges")));
    void refreshChanges();
    // Without a watcher the view still works, refreshed with the button.
    watchChanges(repository).catch((error: unknown) => {
      watching.replaceChildren(line("message", describeError(error)));
    });
  }

  /**
   * Shows the notifications about this Project, each with its actions and a way to dismiss it. Drawn again, they would take the
   * focus out of the page when one of them held it: it goes back to the same control, in the same notification or in the one that
   * took its place, or past them; a block of output it goes back to keeps how far it was scrolled.
   */
  function showNotifications(): void {
    const mine = [...shownNotifications.values()].sort((first, second) => first.id - second.id);
    const focused = notificationsView.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const held = focused?.closest<HTMLElement>('[data-testid="notification"]') ?? null;
    const scrolled = focused?.scrollTop ?? 0;
    // A notification can hold several controls alike, as Show Commits for each of the branches it took away: the one in the same place.
    const place = focused === null || held === null ? -1 : alike(focused, held).indexOf(focused);
    notificationsView.hidden = mine.length === 0 && banner === null;
    // The banner of the Operation in progress comes first, and stays in the page while the notifications are drawn again.
    for (const child of [...notificationsView.children]) {
      if (child !== banner?.view) {
        child.remove();
      }
    }
    if (banner !== null && notificationsView.firstElementChild !== banner.view) {
      notificationsView.prepend(banner.view);
    }
    notificationsView.append(...mine.map(notificationView));
    if (focused === null || held === null) {
      return;
    }
    const where = focusOnRedraw(Number(held.dataset.id), mine.map((shown) => shown.id));
    switch (where.to) {
      case "same":
      case "other": {
        const drawn = notificationsView.querySelector<HTMLElement>(`[data-testid="notification"][data-id="${where.id}"]`)!;
        const same = alike(focused, drawn)[place] ?? alike(focused, drawn)[0];
        if (same !== undefined && where.to === "same") {
          same.scrollTop = scrolled;
        }
        (same ?? tabStops(drawn)[0])?.focus({ preventScroll: true });
        break;
      }
      case "past":
        focusPastNotifications();
        break;
    }
  }

  /** Where Tab would go from the notifications, in the view in view, or what it would go back to when nothing comes after them. */
  function stopPastNotifications(): HTMLElement | null {
    const stops = tabStops(views[view]);
    return stops.find((stop) => notificationsView.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING) ?? stops.at(-1) ?? null;
  }

  /** Puts the focus on {@link stopPastNotifications}. */
  function focusPastNotifications(): void {
    stopPastNotifications()?.focus();
  }

  /** The buttons of the actions of the notification `id`, as it is drawn now. */
  function drawnButtons(id: number): HTMLButtonElement[] {
    return [
      ...notificationsView.querySelectorAll<HTMLButtonElement>(
        `[data-testid="notification"][data-id="${id}"] [data-testid="notification-action"]`,
      ),
    ];
  }

  function notificationView(notification: Notification): HTMLElement {
    const view = document.createElement("div");
    view.className = "notification";
    view.dataset.testid = "notification";
    view.dataset.id = String(notification.id);
    view.dataset.kind = notification.kind.kind;
    const tone = NOTIFICATION_TONES[notification.kind.kind];
    view.dataset.tone = tone;
    const message = document.createElement("div");
    message.className = "notification-message";
    const text = document.createElement("p");
    text.id = `notification-${notification.id}-message`;
    const described = describeNotification(notification);
    text.append(...pathNodes(described.text, described.paths));
    // A group named after its message, not the output under it, so a control inside says which notification it is in.
    view.setAttribute("role", "group");
    view.setAttribute("aria-labelledby", text.id);
    message.append(text);
    // What git and a failed hook wrote, the one output of git a notification shows, as a failure explained in place does. git
    // always writes where a checkout took HEAD, the one operation whose hook after its work can fail.
    if (notification.kind.kind === "hookFailed") {
      // A region in the tab order, so the keyboard can scroll output longer than the block.
      const output = document.createElement("pre");
      output.dataset.testid = "notification-hook-output";
      output.tabIndex = 0;
      output.setAttribute("role", "region");
      output.setAttribute("aria-label", t("hookOutput"));
      output.textContent = notification.kind.output;
      message.append(output);
    }
    const buttons = notification.actions.map((action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.classList.toggle("button-danger", losesWork(action));
      button.dataset.testid = "notification-action";
      button.dataset.action = action.action;
      button.textContent = describeAction(action);
      button.addEventListener("click", async () => {
        const question = questionBefore(notification, action, repositoryInProject(folder, shownRepositories.size, notification.kind.repository.root));
        // The notifications can be drawn again while it is open: the focus then goes to the same button, drawn again, or, once the
        // notification is gone, to another one or where Tab goes after them.
        const returnTo = (): HTMLElement | null =>
          drawnButtons(notification.id).find((drawn) => drawn.textContent === button.textContent) ??
          tabStops(notificationsView)[0] ??
          stopPastNotifications();
        if (question !== null && !(await ask(button, question, returnTo))) {
          return;
        }
        // Those in the page now, which wait whichever drawing the user pressed.
        drawnButtons(notification.id).forEach((drawn) => (drawn.disabled = true));
        clearActionFailure();
        let ended: { outcome: Awaited<ReturnType<typeof actOnNotification>> } | { error: unknown };
        try {
          ended = { outcome: await actOnNotification(notification.id, action) };
        } catch (error) {
          ended = { error };
        }
        whenOpen(() => {
          // A notification that stays, as after showing the commits, can be acted on again.
          drawnButtons(notification.id).forEach((drawn) => (drawn.disabled = false));
          if ("error" in ended) {
            showActionFailure(ended.error);
            return;
          }
          const { outcome } = ended;
          switch (outcome.outcome) {
            case "branchesChanged":
            case "headMoved":
              headMoved(outcome.payload);
              break;
            case "unmergedCommits":
              if (action.action === "showUnmergedCommits") {
                unmergedCommitsView.open(action.branch, outcome.payload);
              }
              break;
            case "resolveConflicts":
              conflictsDialog.open(outcome.payload);
              break;
            case "stashesChanged":
              readStashes(outcome.payload);
              break;
          }
        });
      });
      return button;
    });
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.dataset.testid = "dismiss-notification";
    iconButton(dismiss, "x", t("dismissNotification"));
    dismiss.addEventListener("click", () => void dismissNotification(notification.id));
    const actions = document.createElement("div");
    actions.className = "notification-actions";
    actions.append(...buttons, dismiss);
    view.append(icon(TONE_ICONS[tone]), message, actions);
    return view;
  }
}

/** The controls in `within` alike to `control`: the same test id, and the same action for an action of a notification. */
function alike(control: HTMLElement, within: HTMLElement): HTMLElement[] {
  return [...within.querySelectorAll<HTMLElement>(`[data-testid="${control.dataset.testid}"]`)].filter(
    (found) => found.dataset.action === control.dataset.action,
  );
}

/** The elements in `root` the Tab key stops at, in the order it does: shown, enabled, and not taken out of the order. */
function tabStops(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [tabindex], [contenteditable="true"]')].filter(
    (found) => found.tabIndex >= 0 && !(found as HTMLButtonElement).disabled && found.getClientRects().length > 0,
  );
}

/** Whether `changes` holds anything to commit or to resolve: the files git ignores do not count. */
function hasUncommittedChanges(changes: ChangeSet): boolean {
  return changes.conflicts.changes.length > 0 || changes.changes.some((change) => change.status !== "ignored");
}

/** Whether `found`, inside `container`, shows when `container` does: neither it nor what holds it up to `container` is hidden. */
function shownWithin(found: HTMLElement, container: HTMLElement): boolean {
  for (let at: HTMLElement | null = found; at !== null && at !== container; at = at.parentElement) {
    if (at.hidden) {
      return false;
    }
  }
  return true;
}

/** How much a notification asks of the user: news, or something left to do before work goes on as usual. */
type NotificationTone = "info" | "warning";

const NOTIFICATION_TONES: Record<Notification["kind"]["kind"], NotificationTone> = {
  hookNotFinished: "warning",
  hookFailed: "warning",
  branchesDeleted: "info",
  conflictsUnresolved: "warning",
  historyRewritten: "info",
  stashKept: "warning",
};

const TONE_ICONS: Record<NotificationTone, IconName> = { info: "info", warning: "triangle-alert" };

/** The features the Repository's git is too old for, shown disabled with the version each needs. */
async function showUnavailableFeatures(repository: Repository, container: HTMLElement): Promise<void> {
  let states;
  try {
    states = await capabilities(repository);
  } catch {
    // Without a usable git, the changes view already says what is wrong.
    return;
  }
  const unavailable = states.filter((state) => !state.available);
  if (unavailable.length === 0) {
    return;
  }
  container.className = "unavailable-features";
  container.dataset.testid = "unavailable-features";
  const title = document.createElement("h2");
  title.textContent = t("unavailableFeaturesTitle");
  const list = document.createElement("ul");
  for (const state of unavailable) {
    const item = document.createElement("li");
    item.dataset.capability = state.capability;
    item.setAttribute("aria-disabled", "true");
    item.textContent = t("unavailableFeature", {
      feature: t(CAPABILITY_LABELS[state.capability]),
      required: formatVersion(state.required),
    });
    list.append(item);
  }
  container.replaceChildren(title, list);
}

const CAPABILITY_LABELS: Record<Capability, StringKey> = {
  rebaseUpdateRefs: "capabilityRebaseUpdateRefs",
};

/** Whether `action` loses the user's work, or something on a remote: its button is a danger one. */
function losesWork(action: NotificationAction): boolean {
  return action.action === "dropStash" || action.action === "deleteRemoteBranch";
}

/**
 * What gikli asks before `action` of `notification`, or null for one it takes at once. It names the Repository as `repository`
 * where the Project holds several (null where it holds one), as the notification may be about one out of view.
 */
function questionBefore(notification: Notification, action: NotificationAction, repository: string | null): Question | null {
  if (action.action === "dropStash" && notification.kind.kind === "stashKept") {
    return dropStashQuestion(notification.kind.stash, repository);
  }
  if (action.action === "deleteRemoteBranch") {
    const { remote, branch } = action.upstream;
    return {
      about: action.action,
      title: repository === null ? t("deleteRemoteBranchTitle", { remote, branch }) : t("deleteRemoteBranchTitleIn", { remote, branch, repository }),
      explanation: t("deleteRemoteBranchExplanation", { remote, branch }),
      paths: [`${remote}/${branch}`, branch, ...(repository === null ? [] : [repository])],
      action: t("deleteRemoteBranchConfirm"),
      loses: true,
    };
  }
  return null;
}

/** The label of the button that takes `action`. */
function describeAction(action: NotificationAction): string {
  switch (action.action) {
    case "restoreBranches":
    case "resolveConflicts":
    case "restoreBackup":
    case "dropStash":
      return t(action.action);
    case "showUnmergedCommits":
      return t("showUnmergedCommits", { branch: action.branch });
    case "deleteRemoteBranch":
      return t("deleteRemoteBranch", { remote: action.upstream.remote, branch: action.upstream.branch });
  }
}
