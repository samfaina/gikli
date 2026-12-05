// The views of one open Project, with everything they hold: its changes, its log, its diff and their edits, its stashes, its
// dialogs, its status area, its notifications under the header of the view in view, and the long operations running in its
// Repositories above its status area. Each Project tab has state and markup of its own, so the window holds several side by side
// and shows one at a time; the window gives each the events from the core that are about it.

import { confirm } from "@tauri-apps/plugin-dialog";

import {
  actOnNotification,
  addRepository,
  capabilities,
  cherryPick,
  createChangelist,
  deleteChangelist,
  dismissNotification,
  fetchAll,
  formatVersion,
  ignoreRepository,
  operationInProgress,
  readChanges,
  removeRepository,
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
  type Notification,
  type NotificationAction,
  type Project,
  type Repository,
} from "./core";
import { createBlockedCheckoutDialog } from "./blocked-checkout-dialog";
import { createBlockedMergeDialog } from "./blocked-merge-dialog";
import { createBranchSelector } from "./branch-selector";
import { createChangeSelection } from "./change-selection";
import {
  changeDetails,
  changeList,
  changelistButton,
  changelistForm,
  focusChangeRow,
  STATUS_LABELS,
  type ChangelistActions,
} from "./changes-list";
import { createCommitPanel } from "./commit-panel";
import { createConflictsDialog } from "./conflicts-dialog";
import { createDeleteBranchesDialog } from "./delete-branches-dialog";
import { createDiffView } from "./diff-view";
import { copyTemplates, line } from "./dom";
import { icon, iconButton, type IconName, labelWithIcon } from "./icons";
import { describeError, errorView } from "./failures";
import { createFileHistoryView } from "./file-history";
import { createLocalCommitsDialog } from "./local-commits-dialog";
import { SHORT_HASH_LENGTH } from "./log-details";
import { createLogView } from "./log-view";
import { type ProjectView } from "./navigation-bar";
import { createNewBranchDialog } from "./new-branch-dialog";
import { type OperationsHost } from "./operation-in-progress";
import { describeOperation, repositoryInProject, type RunningOperations } from "./operations-view";
import { createPullDialog } from "./pull-dialog";
import { createPushDialog } from "./push-dialog";
import { createRejectedPushDialog } from "./rejected-push-dialog";
import { createRenameBranchDialog } from "./rename-branch-dialog";
import { createStashDialog } from "./stash-dialog";
import { createStashesView } from "./stashes-view";
import { createStatusArea } from "./status-area";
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
   * Shows its view `view`: Changes, or the Log or the Stashes of its Repository in view. Each view stays as the user left it,
   * selection included, while another shows. With null its views give way to one of the window's, as Settings, and stay as
   * they are.
   */
  showView(view: ProjectView | null): void;
  /** Shows its Project again as `project` has it now, as after a Repository was added to it, ignored or removed. */
  show(project: Project): void;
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
  /** Shows an error above its views. `retry`, if given, runs once the user has done what an explained failure offers. */
  report(error: unknown, retry?: () => void): void;
  /** Whether it shows the Repository at `root`. */
  shows(root: string): boolean;
  /** What a long operation in one of its Repositories does, naming the Repository only where the Project holds several. */
  describeOperation(operation: LongOperation): string;
  /** What its tab marks: whether its Repositories have uncommitted changes, and whether one has an Operation in progress. */
  readonly state: ProjectState;
  /**
   * Lets go of what it holds, as its tab closes: its file history, the reads of its Log and its Stashes, and the watchers of its
   * Repositories that no other tab shows. Its edits are saved first, with `saveEdits`.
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
  /**
   * Puts its views in the page: `body` where the views of the window's body go, and `foot` where those at its foot go. It is called
   * before anything is drawn in them, so that a screen reader announces what their live regions show from the start.
   */
  place(body: HTMLElement, foot: HTMLElement): void;
  /** It shows another of its views, as when the Log closed with Escape, so the Navigation bar marks it while its tab is in view. */
  viewChanged(view: ProjectView): void;
  /** Whether another tab shows the Repository at `root`: the core watches a Repository once, for every tab that shows it. */
  shownElsewhere(root: string): boolean;
  /** The long operations running, whose strip above its status area shows those in its Repositories. */
  operations: RunningOperations;
  /** Its {@link ProjectTab.state} may have changed, as after a read of its changes or of its status area. */
  stateChanged(): void;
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
  const pushSection = element<HTMLElement>("push-dialog");
  const changesActions = element<HTMLElement>("changes-actions");
  const repositoryNames = [element<HTMLElement>("log-repository"), element<HTMLElement>("stashes-repository")];
  element<HTMLElement>("changes-title").textContent = t("changesTitle");
  const notificationsView = element<HTMLElement>("notifications");
  notificationsView.setAttribute("aria-label", t("notificationsTitle"));
  const operationsStrip = element<HTMLElement>("operations");
  operationsStrip.setAttribute("aria-label", t("operationsTitle"));

  /** Each view, in an element of its own that also holds what opens over it in its place, as the diff over Changes. */
  const views: Record<ProjectView, HTMLElement> = {
    changes: element<HTMLElement>("changes-view"),
    log: element<HTMLElement>("log-view"),
    stashes: element<HTMLElement>("stashes-view"),
  };

  /** What the Log and the Stashes say while the Project has no Repository for them to show. */
  const noRepository = {
    log: line("no-repository", t("noRepositoryInView")),
    stashes: line("no-repository", t("noRepositoryInView")),
  };
  for (const [name, message] of Object.entries(noRepository)) {
    message.className = "view-empty";
    message.hidden = true;
    views[name as "log" | "stashes"].append(message);
  }

  /** The view in view, or the one that comes back when the window gives its views their place again. */
  let view: ProjectView = "changes";

  /** Whether its views show, or one of the window's, as Settings, has their place. */
  let viewsShown = true;

  /** The root of the Repository the Log and the Stashes show, as the user last chose it in a Project of several. */
  let viewedRoot: string | null = null;

  /** The view the file history was last asked for from: it opens over Changes or over the Log. */
  let fileHistoryOwner: ProjectView = "changes";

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
      (shown): shown is HTMLElement => shown instanceof HTMLElement && shown !== screen && shown !== notificationsView && !shown.hidden,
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
   * Puts the notifications under the header of the view in view, or at its top when a screen opened over it hides its header,
   * as the diff does.
   */
  function placeNotifications(): void {
    const container = views[view];
    const header = [...container.querySelectorAll<HTMLElement>(".view-header")].find((found) => shownWithin(found, container));
    if (header !== undefined) {
      if (header.nextElementSibling !== notificationsView) {
        header.after(notificationsView);
      }
    } else if (container.firstElementChild !== notificationsView) {
      container.prepend(notificationsView);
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

  /** The Repository the Log and the Stashes show, if the Project has one. */
  function repositoryInView(): Repository | null {
    const repositories = [...shownRepositories.values()].map((shown) => shown.repository);
    return repositories.find((repository) => repository.root === viewedRoot) ?? repositories[0] ?? null;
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
    if (repository !== null && !opened) {
      if (next === "log") {
        logView.open(repository);
      } else if (next === "stashes") {
        stashesView.open(repository);
      }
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

  /** The Repositories shown, by root, each with the function that reads its changes again. */
  const shownRepositories = new Map<string, { repository: Repository; refresh: () => void }>();

  /** The roots of the Repositories of the Project, as it was last shown. */
  let roots = new Set(project.repositories.map((repository) => repository.root));

  /** Whether each Repository of the Project has uncommitted changes, by root, as its last read of its changes found. */
  const uncommitted = new Map<string, boolean>();

  /** Whether each Repository of the Project has an Operation in progress, by root, as its last read found. */
  const inProgress = new Map<string, boolean>();

  /** Notes what the last read of the Repository at `root` found in `found`, and tells the window when that changes. */
  function note(found: Map<string, boolean>, root: string, value: boolean): void {
    if (roots.has(root) && found.get(root) !== value) {
      found.set(root, value);
      start.stateChanged();
    }
  }

  /** The notifications raised about this Project, by id. */
  const shownNotifications = new Map<number, Notification>(start.notifications.map((notification) => [notification.id, notification]));

  const diffView = createDiffView(element, {
    errorView,
    opened: () => cover(diffSection, "changes"),
    closed: (path) => {
      uncover(diffSection);
      focusChangeRow(projectView, path);
    },
  });

  /** What shows the operations half done in the Repositories of this Project, and takes the actions on them. */
  const operationsHost: OperationsHost = {
    read: async (repository) => {
      const operation = await operationInProgress(folder, repository);
      note(inProgress, repository.root, operation !== null);
      return operation;
    },
    take: async (repository, action) => {
      try {
        await takeOperationAction(folder, repository, action);
      } catch (error) {
        report(error);
      } finally {
        // An action that failed may still have moved HEAD, as when a hook after a commit fails.
        headMoved(repository);
      }
    },
  };

  const statusArea = createStatusArea(element, describeError, (repository) => branchSelector.toggle(repository), operationsHost);

  const logView = createLogView(element, {
    errorView,
    opened: () => setView("log"),
    // As when it closes with Escape, or after a revert, whose commit waits in Changes.
    closed: () => {
      if (view === "log") {
        setView("changes");
      }
    },
    showFileHistory: (repository, path) => {
      fileHistoryOwner = "log";
      fileHistoryView.open(repository, path);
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
      logView.close();
      headMoved(repository);
    },
  });

  const branchSelector = createBranchSelector(element, {
    errorView,
    project: () => folder,
    newBranch: (repository) => newBranchDialog.open(repository, { kind: "head" }, "HEAD"),
    headMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
    mergeBlocked: (repository, branch, blocked) => blockedMergeDialog.open(repository, branch, blocked),
    localCommitsWouldBeLost: (repository, lost) => localCommitsDialog.open(repository, lost),
    operations: operationsHost,
  });

  const localCommitsDialog = createLocalCommitsDialog(element, {
    errorView,
    project: () => folder,
    headMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
  });

  const newBranchDialog = createNewBranchDialog(element, {
    errorView,
    branchesMoved: (repository) => headMoved(repository),
    checkoutBlocked: (repository, target, blocked) => blockedCheckoutDialog.open(repository, target, blocked),
  });

  const blockedCheckoutDialog = createBlockedCheckoutDialog(element, {
    errorView,
    project: () => folder,
    headMoved: (repository) => headMoved(repository),
  });

  const blockedMergeDialog = createBlockedMergeDialog(element, {
    errorView,
    project: () => folder,
    headMoved: (repository) => headMoved(repository),
  });

  const pullDialog = createPullDialog(element, {
    errorView,
    project: () => folder,
    branchesMoved: (repository) => headMoved(repository),
  });

  const renameBranchDialog = createRenameBranchDialog(element, {
    errorView,
    branchesMoved: (repository) => headMoved(repository),
  });

  const deleteBranchesDialog = createDeleteBranchesDialog(element, {
    errorView,
    project: () => folder,
    branchesMoved: (repository) => headMoved(repository),
  });

  const unmergedCommitsView = createUnmergedCommitsView(element);

  const conflictsDialog = createConflictsDialog(element, {
    errorView,
    project: () => folder,
    conflictsChanged: (repository) => headMoved(repository),
  });

  /**
   * HEAD of `repository` moved, or its branches changed: the status area, its changes and the log, when it shows it, are read
   * again at once, without waiting for the watcher.
   */
  function headMoved(repository: Repository): void {
    statusArea.refresh(repository.root);
    shownRepositories.get(repository.root)?.refresh();
    logView.refreshIfShown(repository);
  }

  const fileHistoryView = createFileHistoryView(element, {
    errorView,
    opened: () => cover(fileHistorySection, fileHistoryOwner),
    closed: () => uncover(fileHistorySection),
  });

  const stashesView = createStashesView(element, {
    errorView,
    opened: () => setView("stashes"),
    // As when it closes with Escape.
    closed: () => {
      if (view === "stashes") {
        setView("changes");
      }
    },
    newStash: (repository) => openStashDialog(repository),
    unstash: (repository, stash) => unstashDialog.open(repository, stash),
  });

  const unstashDialog = createUnstashDialog(element, {
    errorView,
    project: () => folder,
    unstashed: (repository) => {
      // A branch from a stash moves HEAD, and any unstash changes the files and the stashes.
      headMoved(repository);
      stashesView.refreshIfShown(repository);
    },
  });

  const stashDialog = createStashDialog(element, {
    errorView,
    stashed: (repository) => {
      shownRepositories.get(repository.root)?.refresh();
      stashesView.refreshIfShown(repository);
    },
  });

  /** Opens the stash dialog on `repository`, offering every Repository the tab shows. */
  function openStashDialog(repository: Repository): void {
    stashDialog.open(
      repository,
      [...shownRepositories.values()].map((shown) => shown.repository),
    );
  }

  const rejectedPushDialog = createRejectedPushDialog(element, {
    errorView,
    branchesMoved: (repository) => headMoved(repository),
  });

  const pushDialog = createPushDialog(element, {
    errorView,
    pushRejected: (repository, target, tags, pushed) => rejectedPushDialog.open(repository, target, tags, pushed),
    opened: () => cover(pushSection, "changes"),
    closed: () => uncover(pushSection),
    branchesMoved: (repository) => statusArea.refresh(repository.root),
  });

  show(project);
  showNotifications();
  layout();
  const stopShowingOperations = start.operations.showIn(
    operationsStrip,
    ({ operation }) => operation.kind !== "clone" && shownRepositories.has(operation.repository.root),
    describeRunning,
  );

  /** What `operation` does, naming its Repository only where the Project holds several. */
  function describeRunning(operation: LongOperation): string {
    return describeOperation(
      operation,
      operation.kind === "clone" ? null : repositoryInProject(folder, shownRepositories.size, operation.repository.root),
    );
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
      for (const { refresh } of shownRepositories.values()) {
        refresh();
      }
    },
    refreshDiff: () => void diffView.refresh(),
    report,
    shows: (root) => shownRepositories.has(root),
    describeOperation: describeRunning,
    get state() {
      return {
        changes: [...uncommitted.values()].some(Boolean),
        operationInProgress: [...inProgress.values()].some(Boolean),
      };
    },
    close,
  };

  function close(): void {
    // Each dialog and popup closes as if the user closed it: the core hears of the conflicts dialog, and pending reads and timers
    // stop. A dialog whose action is running stays until it ends, as when the user closes it.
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
    stopShowingOperations();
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
      case "operationFinished":
        // A fetch, a commit or a clone can move a branch or its upstream.
        statusArea.refresh();
        break;
      case "filesChanged":
        shownRepositories.get(event.payload.repository.root)?.refresh();
        statusArea.refresh(event.payload.repository.root);
        stashesView.refreshIfShown(event.payload.repository);
        if (diffView.shownRoot() === event.payload.repository.root) {
          void diffView.refresh();
        }
        break;
      case "conflictsLeft":
        if (shownRepositories.has(event.payload.repository.root)) {
          conflictsDialog.open(event.payload.repository);
        }
        break;
    }
  }

  function report(error: unknown, retry?: () => void): void {
    projectView.prepend(errorView(error, retry));
  }

  /** Shows `project`: the Repositories gikli offers to add, the ones that broke, the ignored ones, and the changes of the others. */
  function show(project: Project): void {
    // A Repository that leaves the view, removed or ignored, is no longer watched, unless another tab shows it.
    const shownRoots = new Set(project.repositories.map((repository) => repository.root));
    for (const { repository } of shownRepositories.values()) {
      if (!shownRoots.has(repository.root) && !start.shownElsewhere(repository.root)) {
        void unwatchChanges(repository);
      }
    }
    // The Log and the Stashes of a Repository that left close, so neither shows what is no longer the Project's.
    const viewed = repositoryInView();
    if (viewed !== null && !shownRoots.has(viewed.root)) {
      logView.close();
      stashesView.close();
      viewedRoot = null;
    }
    shownRepositories.clear();
    roots = shownRoots;
    for (const found of [uncommitted, inProgress]) {
      for (const root of found.keys()) {
        if (!roots.has(root)) {
          found.delete(root);
        }
      }
    }
    statusArea.show(project.repositories);
    // A Project with one Repository has its actions in the header of Changes; in one of several each Repository keeps its own.
    changesActions.replaceChildren();
    const several = project.repositories.length > 1;
    // The Log and the Stashes name the Repository they show only where it is not the Project's only one.
    repositoryNames.forEach((name) => (name.hidden = !several));
    const options = document.createElement("div");
    void viewOptions().then((view) => options.replaceWith(view));
    const choose = (choice: typeof addRepository, repository: Repository) => choice(project.folder, repository);
    projectView.replaceChildren(
      line("project-folder", t("projectFolder", { folder: project.folder })),
      ...repositoryChoices("unregistered-repositories", t("unregisteredRepositoriesTitle"), project.unregisteredRepositories, (repository) => [
        { testId: "add-repository", text: t("addRepository"), act: () => choose(addRepository, repository) },
        { testId: "ignore-repository", text: t("ignoreRepository"), act: () => choose(ignoreRepository, repository) },
      ]),
      ...repositoryChoices("invalid-repositories", t("invalidRepositoriesTitle"), project.invalidRepositories, (repository) => [
        { testId: "remove-repository", text: t("removeRepository"), act: () => choose(removeRepository, repository) },
      ]),
      ...project.repositories.map((repository) => repositoryView(repository, several)),
      ...repositoryChoices("ignored-repositories", t("ignoredRepositoriesTitle"), project.ignoredRepositories, (repository) => [
        { testId: "add-repository", text: t("addRepository"), act: () => choose(addRepository, repository) },
      ]),
    );
    // The options of the view end its header, after its actions.
    changesActions.append(options);
    // The strip of the long operations shows those of the Repositories shown now, each named as their count asks, and the tab
    // marks what happens in them: only now does the tab show them all again.
    start.operations.refresh();
    start.stateChanged();
  }

  /**
   * A titled list of `repositories`, each with the buttons `choices` gives it; nothing when the
   * list is empty. A choice shows the Project again once made.
   */
  function repositoryChoices(
    testId: string,
    title: string,
    repositories: Repository[],
    choices: (repository: Repository) => RepositoryChoice[],
  ): HTMLElement[] {
    if (repositories.length === 0) {
      return [];
    }
    const section = document.createElement("section");
    section.className = "repository-choices";
    section.dataset.testid = testId;
    const heading = document.createElement("h2");
    heading.textContent = title;
    const list = document.createElement("ul");
    for (const repository of repositories) {
      const item = document.createElement("li");
      const root = document.createElement("span");
      root.textContent = repository.root;
      const buttons = choices(repository).map((choice) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.testid = choice.testId;
        button.textContent = choice.text;
        button.addEventListener("click", async () => {
          buttons.forEach((other) => (other.disabled = true));
          try {
            show(await choice.act());
          } catch (error) {
            report(error);
            buttons.forEach((other) => (other.disabled = false));
          }
        });
        return button;
      });
      item.append(root, ...buttons);
      list.append(item);
    }
    section.append(heading, list);
    return [section];
  }

  /** The options of the changes view: grouping by folder and showing ignored files. */
  async function viewOptions(): Promise<HTMLElement> {
    const current = await settings();
    const options = document.createElement("div");
    options.className = "view-options";
    options.append(
      settingCheckbox("group-by-folder", t("groupByFolder"), current.changeGrouping === "folder", (checked) =>
        setChangeGrouping(checked ? "folder" : "flat"),
      ),
      settingCheckbox("show-ignored-files", t("showIgnoredFiles"), current.showIgnoredFiles, (checked) =>
        setShowIgnoredFiles(checked),
      ),
    );
    return options;
  }

  /** A labelled checkbox for a setting of the changes view: it saves the setting with `save`, then reads every shown Repository's changes again. */
  function settingCheckbox(
    testId: string,
    text: string,
    checked: boolean,
    save: (checked: boolean) => Promise<unknown>,
  ): HTMLLabelElement {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.testid = testId;
    input.checked = checked;
    input.addEventListener("change", async () => {
      input.disabled = true;
      try {
        await save(input.checked);
        for (const { refresh } of shownRepositories.values()) {
          refresh();
        }
      } catch (error) {
        input.checked = !input.checked;
        projectView.prepend(errorView(error));
      } finally {
        input.disabled = false;
      }
    });
    label.append(input, document.createTextNode(text));
    return label;
  }

  /**
   * A Repository's root and its uncommitted changes, with its actions: in the header of Changes, or beside the changes when
   * the Project has `several` Repositories, where they also open its Log and its Stashes.
   */
  function repositoryView(repository: Repository, several: boolean): HTMLElement {
    const section = document.createElement("section");
    section.className = "repository";
    const header = document.createElement("div");
    header.className = "changes-header";
    const title = document.createElement("h2");
    title.textContent = t("localChangesTitle");
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.dataset.testid = "refresh-changes";
    refresh.className = "button-ghost";
    labelWithIcon(refresh, "refresh-cw", t("refreshChanges"));
    const openLog = document.createElement("button");
    openLog.type = "button";
    openLog.dataset.testid = "open-repository-log";
    openLog.className = "button-ghost";
    labelWithIcon(openLog, "git-graph", t("logOpen"));
    openLog.addEventListener("click", () => {
      viewedRoot = repository.root;
      logView.open(repository);
    });
    const stashButton = document.createElement("button");
    stashButton.type = "button";
    stashButton.dataset.testid = "open-stash";
    stashButton.className = "button-ghost";
    labelWithIcon(stashButton, "archive", t("stashOpen"));
    stashButton.addEventListener("click", () => openStashDialog(repository));
    const openStashes = document.createElement("button");
    openStashes.type = "button";
    openStashes.dataset.testid = "open-repository-stashes";
    openStashes.className = "button-ghost";
    labelWithIcon(openStashes, "layers", t("stashesOpen"));
    openStashes.addEventListener("click", () => {
      viewedRoot = repository.root;
      stashesView.open(repository);
    });
    const fetchButton = document.createElement("button");
    fetchButton.type = "button";
    fetchButton.dataset.testid = "fetch-all";
    fetchButton.className = "button-ghost";
    labelWithIcon(fetchButton, "cloud-download", t("fetchAll"));
    fetchButton.addEventListener("click", async () => {
      fetchButton.disabled = true;
      try {
        await fetchAll(repository);
      } catch (error) {
        changes.prepend(errorView(error));
        drawnChanges = null;
      } finally {
        fetchButton.disabled = false;
        statusArea.refresh(repository.root);
      }
    });
    const pushButton = document.createElement("button");
    pushButton.type = "button";
    pushButton.dataset.testid = "open-push";
    pushButton.className = "button-ghost";
    labelWithIcon(pushButton, "arrow-up-from-line", t("pushOpen"));
    pushButton.addEventListener("click", () => pushDialog.open(repository));
    const pullButton = document.createElement("button");
    pullButton.type = "button";
    pullButton.dataset.testid = "open-pull";
    pullButton.className = "button-ghost";
    labelWithIcon(pullButton, "arrow-down-to-line", t("pullOpen"));
    pullButton.addEventListener("click", () => pullDialog.open(repository));
    // Outside the rows, which are drawn again on every read: what the user is typing stays.
    const form = changelistForm(() => void refreshChanges());
    const changes = document.createElement("div");
    changes.dataset.testid = "changes";
    // What the rows show. Rows drawn again under the mouse lose the click or the drag that started on
    // them, so a read that finds the same leaves them alone. null when something else is on show.
    let drawnChanges: string | null = null;
    const runChangelistAction = async (action: () => Promise<unknown>): Promise<void> => {
      try {
        await action();
        void refreshChanges();
      } catch (error) {
        changes.prepend(errorView(error));
        drawnChanges = null;
      }
    };
    const describeChange = (change: Change): string => [t(STATUS_LABELS[change.status]), ...changeDetails(change)].join(" · ");
    const selection = createChangeSelection({
      repository,
      changes,
      run: (action) => void runChangelistAction(action),
      changed: () => void refreshChanges(),
      describeError,
      describeChange,
      showFileHistory: (path) => {
        fileHistoryOwner = "changes";
        fileHistoryView.open(repository, path);
      },
    });
    const commitPanel = createCommitPanel({
      repository,
      project: () => folder,
      describeChange,
      committed: () => void refreshChanges(),
      openPushDialog: () => pushDialog.open(repository),
      pushRejected: (target, pushed) => rejectedPushDialog.open(repository, target, "none", pushed),
      branchesMoved: () => statusArea.refresh(repository.root),
      errorView,
    });
    const newChangelist = changelistButton("new-changelist", t("newChangelist"), () =>
      form.open({
        title: t("changelistFormNewTitle"),
        submit: t("changelistFormCreate"),
        name: "",
        description: "",
        comment: null,
        save: ({ name, description }) => createChangelist(repository, name, description),
      }),
    );
    newChangelist.replaceChildren(icon("plus"), t("newChangelist"));
    if (several) {
      header.append(title, fetchButton, pullButton, pushButton, openLog, stashButton, openStashes, newChangelist, refresh);
    } else {
      changesActions.append(fetchButton, pullButton, pushButton, stashButton, newChangelist, refresh);
    }
    const watching = document.createElement("div");
    const features = document.createElement("div");
    const changesColumn = document.createElement("div");
    changesColumn.className = "changes-column";
    changesColumn.append(form.view, selection.form, selection.rollbackForm, selection.menu, watching, changes, features);
    const body = document.createElement("div");
    body.className = "repository-body";
    body.append(changesColumn, commitPanel.view);
    section.append(line("repository-root", t("repositoryRoot", { root: repository.root })), ...(several ? [header] : []), body);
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
              // The row the user was on stays theirs when the rows are drawn again.
              const focused = changes.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.path : undefined;
              changes.replaceChildren(changeList(changeSet, actions));
              // Changelists are not what Staging mode shows, so there is nothing to add one to.
              newChangelist.hidden = changeSet.staging !== null;
              selection.drawn(changeSet);
              commitPanel.drawn(changeSet);
              drawnChanges = found;
              if (focused !== undefined) {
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
    shownRepositories.set(repository.root, { repository, refresh: () => void refreshChanges() });
    refresh.addEventListener("click", () => void refreshChanges());
    changes.replaceChildren(line("message", t("readingChanges")));
    void refreshChanges();
    // Without a watcher the view still works, refreshed with the button.
    watchChanges(repository).catch((error: unknown) => {
      watching.replaceChildren(line("message", describeError(error)));
    });
    return section;
  }

  /** Shows the notifications about this Project, each with its actions and a way to dismiss it. */
  function showNotifications(): void {
    const mine = [...shownNotifications.values()].sort((first, second) => first.id - second.id);
    notificationsView.hidden = mine.length === 0;
    notificationsView.replaceChildren(...mine.map(notificationView));
  }

  function notificationView(notification: Notification): HTMLElement {
    const view = document.createElement("div");
    view.className = "notification";
    view.dataset.testid = "notification";
    view.dataset.kind = notification.kind.kind;
    const tone = NOTIFICATION_TONES[notification.kind.kind];
    view.dataset.tone = tone;
    const message = document.createElement("p");
    message.textContent = describeNotification(notification);
    const buttons = notification.actions.map((action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button-ghost";
      button.dataset.testid = "notification-action";
      button.dataset.action = action.action;
      button.textContent = describeAction(action);
      button.addEventListener("click", async () => {
        if (!(await confirmAction(notification, action))) {
          return;
        }
        buttons.forEach((other) => (other.disabled = true));
        try {
          const outcome = await actOnNotification(notification.id, action);
          switch (outcome.outcome) {
            case "projectChanged":
              show(outcome.payload);
              break;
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
              stashesView.refreshIfShown(outcome.payload);
              break;
          }
          // A notification that stays, as after showing the commits, can be acted on again.
          buttons.forEach((other) => (other.disabled = false));
        } catch (error) {
          report(error);
          buttons.forEach((other) => (other.disabled = false));
        }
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
  unregisteredRepository: "info",
  invalidRepository: "warning",
  hookNotFinished: "warning",
  branchesDeleted: "info",
  rebaseStopped: "warning",
  conflictsUnresolved: "warning",
  historyRewritten: "info",
  stashKept: "warning",
};

const TONE_ICONS: Record<NotificationTone, IconName> = { info: "info", warning: "triangle-alert" };

/** A button that changes which Repositories the Project holds, and returns the Project after the change. */
interface RepositoryChoice {
  testId: string;
  text: string;
  act: () => Promise<Project>;
}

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

/** Whether the user confirms `action` of `notification`, for an action that loses work; any other goes on at once. */
async function confirmAction(notification: Notification, action: NotificationAction): Promise<boolean> {
  if (action.action !== "dropStash" || notification.kind.kind !== "stashKept") {
    return true;
  }
  const { stash } = notification.kind;
  return confirm(t("dropStashConfirm", { name: stash.name, message: stash.message }), { title: t("dropStash"), kind: "warning" });
}

function describeNotification(notification: Notification): string {
  switch (notification.kind.kind) {
    case "unregisteredRepository":
      return t("notificationUnregisteredRepository", { root: notification.kind.repository.root });
    case "invalidRepository":
      return t("notificationInvalidRepository", { root: notification.kind.repository.root });
    case "hookNotFinished":
      return t("notificationHookNotFinished", { root: notification.kind.repository.root, hook: notification.kind.hook });
    case "branchesDeleted": {
      const { branches, repository } = notification.kind;
      const names = branches.map((branch) => branch.name).join(", ");
      const unmerged = branches.filter((branch) => branch.unmerged).map((branch) => branch.name);
      return unmerged.length === 0
        ? t("notificationBranchesDeleted", { branches: names, root: repository.root })
        : t("notificationBranchesDeletedUnmerged", { branches: names, root: repository.root, unmerged: unmerged.join(", ") });
    }
    case "rebaseStopped":
      return t("notificationRebaseStopped", { root: notification.kind.repository.root });
    case "conflictsUnresolved":
      return t("notificationConflictsUnresolved", { root: notification.kind.repository.root });
    case "historyRewritten": {
      const { repository, rewrite, backup } = notification.kind;
      const key = { undoCommit: "notificationCommitUndone", amend: "notificationCommitAmended", dropLocalCommits: "notificationLocalCommitsDropped" } as const;
      return t(key[rewrite], {
        hash: backup.commit.slice(0, SHORT_HASH_LENGTH),
        branch: backup.branch ?? "HEAD",
        root: repository.root,
        backup: backup.reference,
      });
    }
    case "stashKept": {
      const { repository, stash } = notification.kind;
      return t("notificationStashKept", { name: stash.name, message: stash.message, root: repository.root });
    }
  }
}

/** The label of the button that takes `action`. */
function describeAction(action: NotificationAction): string {
  switch (action.action) {
    case "addRepository":
    case "ignoreRepository":
    case "removeRepository":
    case "restoreBranches":
    case "continueRebase":
    case "abortRebase":
    case "resolveConflicts":
    case "abortOperation":
    case "restoreBackup":
    case "dropStash":
      return t(action.action);
    case "showUnmergedCommits":
      return t("showUnmergedCommits", { branch: action.branch });
    case "deleteRemoteBranch":
      return t("deleteRemoteBranch", { remote: action.upstream.remote, branch: action.upstream.branch });
  }
}
