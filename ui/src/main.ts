// The window: its Navigation bar, the strip of Project tabs above its views with the + that opens a Project and the shortcuts
// that go through the tabs, the welcome screen while no tab is open, the clone form, the Settings and Operation Log views, the
// prompts, and every open Project, each in a Project tab of its own, whose tab marks what happens in it. A clone opens its tab
// as it starts, and the tab becomes the cloned Project once it ends. The events from the core come here, and each goes to what it
// is about: a notification to the tab of its Project, a long operation to the tab that shows its Repository or, for a clone, to
// its tab.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";

import {
  addRepository,
  answerPrompt,
  cancelPrompt,
  checkGit,
  clearOperationLog,
  cloneDestination,
  cloneRepository,
  cloneUrlForms,
  createRepository,
  formatVersion,
  handedOverFolders,
  isFailure,
  notifications,
  onCoreEvent,
  onFolderHandedOver,
  openProject,
  operationLog,
  pendingPrompts,
  recentProjects,
  removeRecentProject,
  runningOperations,
  setAddCherryPickedFromForProtectedBranches,
  setAutoUpdateIfPushRejected,
  setClearCommitMessageAfterCommit,
  setCloneSubmodulesRecursively,
  setDiffLocalSideEditable,
  setGitPath,
  setGoToNextFileAfterLastChange,
  setOperationLogSoftWrap,
  setShowPushDialogForCommitAndPush,
  setShowPushDialogOnlyForProtectedBranches,
  setStagingMode,
  setUseCredentialHelper,
  setWarnOnUnusualCommitState,
  settings,
  startupTabs,
  tabClosed,
  tabForProject,
  tabInFront,
  testGit,
  windowClosing,
  windowStays,
  type CloneUrlForms,
  type CoreEvent,
  type GitCheck,
  type LongOperation,
  type Notification,
  type OpenProjectTab,
  type OperationLogEntry,
  type Project,
  type Prompt,
  type PromptKind,
  type RunningOperation,
  type TabForProject,
} from "./core";
import { createCloneTab, type CloneTab } from "./clone-tab";
import { createCloseTabDialog, type CloseQuestion } from "./close-tab-dialog";
import { backButton, isBackEscape } from "./back";
import { element, folderName, hasShortcutKey, isMac } from "./dom";
import { emptyState } from "./empty-state";
import { operationLogEmpty } from "./empty-states";
import type { PathText } from "./path-wrap";
import { displayNames, displayText, type DisplayName } from "./tab-names";
import { gitPathOnOpen } from "./git-path-draft";
import { headerAction, renameAction, toggleAction } from "./header-actions";
import { icon, iconButton, labelWithIcon, type IconName } from "./icons";
import { messageActions, messageInPlace } from "./message-in-place";
import { closeModals, createModalDialog, isModalOpen, modalActions, modalDialog, onModalsChange } from "./modal-dialog";
import { createNavigationBar, type ProjectView, type View } from "./navigation-bar";
import { installTooltips } from "./tooltip";
import { describeError, errorMessage, errorView, type FailureOffer } from "./failures";
import { createFloatingMenu } from "./floating-list";
import { createRunningOperations, describeOperation } from "./operations-view";
import { StartScreen } from "./start-screen";
import { createProjectTab, type ProjectTab, type ProjectTabStart } from "./project-tab";
import { takeKeptPanes } from "./kept-panes";
import { createLogEntries } from "./operation-log-entries";
import { belongsToProject, projectOptions, type FilterProject, type ProjectOption } from "./operation-log-filter";
import { makeSelect } from "./select";
import { promptFolder } from "./prompt-source";
import { ReopenedTabs } from "./reopened-tabs";
import { t, type StringKey } from "./strings";
import { tabLifecycle, type TabLifecycle } from "./tab-lifecycle";
import { createTabOverflow, showMarker } from "./tab-overflow-menu";
import { createUnopenedTab, type UnopenedTab } from "./unopened-tab";

const openButton = element<HTMLButtonElement>("open-folder");
const newRepositoryButton = element<HTMLButtonElement>("new-repository");
const welcomeOpenFolderButton = element<HTMLButtonElement>("welcome-open-folder");
const welcomeNewRepositoryButton = element<HTMLButtonElement>("welcome-new-repository");
const cloneButton = element<HTMLButtonElement>("toggle-clone");
const cancelCloneButton = element<HTMLButtonElement>("cancel-clone");
const addProjectButton = element<HTMLButtonElement>("add-project");
const addProjectMenu = element<HTMLElement>("add-project-menu");
/** Opens and closes that menu. Made here, as the strip can hide, and close it, before its button is wired below. */
const addProjectFloating = createFloatingMenu(addProjectMenu);
const recentProjectsMenu = element<HTMLElement>("recent-projects-menu");
const welcomeRecentProjects = element<HTMLElement>("welcome-recent-projects");
const projectStrip = element<HTMLElement>("project-strip");
const tabStrip = element<HTMLElement>("project-tabs");
const windowBody = element<HTMLElement>("window-body");
const windowFoot = element<HTMLElement>("window-foot");
const cloneDialog = element<HTMLDialogElement>("clone-dialog");
const cloneMessages = element<HTMLElement>("clone-messages");
const clonePanel = element<HTMLFormElement>("clone");
const cloneUrlInput = element<HTMLInputElement>("clone-url");
const cloneUrlHttpsInput = element<HTMLInputElement>("clone-url-https");
const cloneUrlSshInput = element<HTMLInputElement>("clone-url-ssh");
const cloneFolderInput = element<HTMLInputElement>("clone-folder");
const browseCloneFolderButton = element<HTMLButtonElement>("browse-clone-folder");
const startCloneButton = element<HTMLButtonElement>("start-clone");
const gitStatus = element<HTMLElement>("git-status");
const gitWarning = element<HTMLElement>("git-warning");
const welcomeView = element<HTMLElement>("welcome");
const welcomeMessages = element<HTMLElement>("welcome-messages");
const settingsPanel = element<HTMLElement>("settings");
const settingsMessages = element<HTMLElement>("settings-messages");
const gitPathInput = element<HTMLInputElement>("git-path");
const testGitButton = element<HTMLButtonElement>("test-git");
const saveGitPathButton = element<HTMLButtonElement>("save-git-path");
const gitTestResult = element<HTMLElement>("git-test-result");
const operationLogPanel = element<HTMLElement>("operation-log");
const operationLogMessages = element<HTMLElement>("operation-log-messages");
/** The card of the Operation Log, which scrolls: what it says while it lists no entry, then the entries. */
const operationLogEntries = element<HTMLElement>("operation-log-entries");
const operationLogStatus = element<HTMLElement>("operation-log-status");
const operationLogList = element<HTMLElement>("operation-log-list");
const softWrapButton = element<HTMLButtonElement>("operation-log-soft-wrap");
const clearOperationLogButton = element<HTMLButtonElement>("clear-operation-log");
const logFilterField = element<HTMLElement>("operation-log-filter-field");
const logFilterSelect = makeSelect(element<HTMLButtonElement>("operation-log-filter"));
const useCredentialHelperInput = element<HTMLInputElement>("use-credential-helper");
const cloneSubmodulesInput = element<HTMLInputElement>("clone-submodules-recursively");
const diffLocalSideEditableInput = element<HTMLInputElement>("diff-local-side-editable");
const goToNextFileInput = element<HTMLInputElement>("go-to-next-file-after-last-change");
const warnOnUnusualCommitStateInput = element<HTMLInputElement>("warn-on-unusual-commit-state");
const clearCommitMessageInput = element<HTMLInputElement>("clear-commit-message-after-commit");
const showPushDialogInput = element<HTMLInputElement>("show-push-dialog-for-commit-and-push");
const showPushDialogOnlyProtectedInput = element<HTMLInputElement>("show-push-dialog-only-for-protected-branches");
const autoUpdateIfPushRejectedInput = element<HTMLInputElement>("auto-update-if-push-rejected");
const addCherryPickedFromInput = element<HTMLInputElement>("add-cherry-picked-from-for-protected-branches");
const stagingModeInput = element<HTMLInputElement>("staging-mode");

installTooltips();
document.title = t("appTitle");
iconButton(addProjectButton, "plus", t("addProject"));
labelWithIcon(openButton, "folder-open", t("openFolder"));
labelWithIcon(cloneButton, "hard-drive-download", t("cloneRepository"));
labelWithIcon(newRepositoryButton, "folder-plus", t("newRepository"));
element<HTMLElement>("clone-title").textContent = t("cloneTitle");
element<HTMLElement>("clone-url-label").textContent = t("cloneUrlLabel");
element<HTMLElement>("clone-url-form-label").textContent = t("cloneUrlFormLabel");
element<HTMLElement>("clone-url-https-label").textContent = t("cloneUrlFormHttps");
element<HTMLElement>("clone-url-ssh-label").textContent = t("cloneUrlFormSsh");
element<HTMLElement>("clone-folder-label").textContent = t("cloneFolderLabel");
element<HTMLElement>("clone-folder-hint").textContent = t("cloneFolderHint");
browseCloneFolderButton.textContent = t("cloneFolderBrowse");
startCloneButton.textContent = t("cloneStart");
cancelCloneButton.textContent = t("cloneCancel");
gitStatus.textContent = t("checkingGit");
tabStrip.setAttribute("aria-label", t("projectTabsTitle"));
element<HTMLElement>("welcome-title").textContent = t("welcomeTitle");
element<HTMLElement>("recent-projects-menu-title").textContent = t("recentProjectsTitle");
element<HTMLElement>("welcome-recent-projects-title").textContent = t("recentProjectsTitle");
welcomeAction("welcome-open-folder", "folder-open", "openFolder", "welcomeOpenFolderHint", openFolderFromDialog);
welcomeAction("welcome-clone", "hard-drive-download", "cloneRepository", "welcomeCloneHint", openCloneForm);
welcomeAction("welcome-new-repository", "folder-plus", "newRepository", "welcomeNewRepositoryHint", newRepositoryFromDialog);
element<HTMLElement>("settings-title").textContent = t("settings");
element<HTMLElement>("settings-git-title").textContent = t("settingsGroupGit");
element<HTMLElement>("settings-commit-title").textContent = t("settingsGroupCommit");
element<HTMLElement>("settings-push-title").textContent = t("settingsGroupPush");
element<HTMLElement>("settings-diff-title").textContent = t("settingsGroupDiff");
element<HTMLElement>("git-path-label").textContent = t("gitPathLabel");
element<HTMLElement>("git-path-hint").textContent = t("gitPathHint");
gitPathInput.placeholder = t("gitPathPlaceholder");
testGitButton.textContent = t("testGit");
saveGitPathButton.textContent = t("saveGitPath");
element<HTMLElement>("operation-log-title").textContent = t("operationLog");
const showSoftWrapPressed = toggleAction(softWrapButton, "text-wrap", t("softWrap"));
headerAction(clearOperationLogButton, "eraser", t("clearOperationLog"));
showClearLabel(false);
// The filter of the Operation Log: no visible label, so its accessible name and its tooltip say what it filters by.
logFilterSelect.setAttribute("aria-label", t("filterByProject"));
logFilterSelect.title = t("filterByProject");
logFilterField.prepend(icon("funnel"));
element<HTMLElement>("use-credential-helper-label").textContent = t("useCredentialHelper");
element<HTMLElement>("use-credential-helper-hint").textContent = t("useCredentialHelperHint");
element<HTMLElement>("clone-submodules-recursively-label").textContent = t("cloneSubmodulesRecursively");
element<HTMLElement>("diff-local-side-editable-label").textContent = t("diffLocalSideEditable");
element<HTMLElement>("go-to-next-file-after-last-change-label").textContent = t("goToNextFileAfterLastChange");
element<HTMLElement>("warn-on-unusual-commit-state-label").textContent = t("warnOnUnusualCommitState");
element<HTMLElement>("clear-commit-message-after-commit-label").textContent = t("clearCommitMessageAfterCommit");
element<HTMLElement>("show-push-dialog-for-commit-and-push-label").textContent = t("showPushDialogForCommitAndPush");
element<HTMLElement>("show-push-dialog-only-for-protected-branches-label").textContent = t("showPushDialogOnlyForProtectedBranches");
element<HTMLElement>("auto-update-if-push-rejected-label").textContent = t("autoUpdateIfPushRejected");
element<HTMLElement>("add-cherry-picked-from-for-protected-branches-label").textContent = t("addCherryPickedFromForProtectedBranches");
element<HTMLElement>("staging-mode-label").textContent = t("stagingMode");
element<HTMLElement>("staging-mode-hint").textContent = t("stagingModeHint");
backButton(element<HTMLButtonElement>("settings-close"));
backButton(element<HTMLButtonElement>("operation-log-close"));

/**
 * An open Project tab: the views of its Project, and the tab that shows its name in the strip. The tab of a clone shows the clone
 * in their place until the clone ends, and then the cloned Project; the tab of a Project that did not open shows why, until it
 * opens.
 */
interface OpenTab {
  /** Its id, which the core gave it, or null while it shows a clone: the core gives a tab its id once there is a Project. */
  id: number | null;
  tab: ProjectTab | CloneTab | UnopenedTab;
  /** Its tab in the strip, with the button that chooses it, the name in it, and the button that closes it. */
  readonly strip: HTMLElement;
  readonly choose: HTMLButtonElement;
  readonly name: HTMLElement;
  readonly close: HTMLButtonElement;
  /** What its tab marks about its Project, in the button that chooses it. */
  readonly marker: HTMLElement;
  /** The notifications about its Project that came while it was out of view, by id, until it comes into view. */
  readonly unread: Set<number>;
  /** Its close: the one under way, if any, and what becomes of what its views end with meanwhile. */
  readonly lifecycle: TabLifecycle;
}

/** The open Project tabs, in the order of the strip. */
const openTabs: OpenTab[] = [];

/** The name each open tab shows, as {@link renameTabs} last worked it out. */
const tabNames = new Map<OpenTab, DisplayName>();

/** What each tab last wrote as its name, so that a tab whose name did not change is left as it is. */
const writtenNames = new WeakMap<OpenTab, string>();

/** The Project tab in view, or null while none is and the welcome screen shows: with no tab open, or while a start reopens them. */
let active: OpenTab | null = null;

/**
 * The start: the opening of the folder given at startup, or of the tabs open when gikli last closed, and what shows while it has no
 * tab in view.
 */
const startScreen = new StartScreen<Parameters<typeof report>>();

/** How long a start may go without a tab in view, once git is checked, before the welcome screen shows meanwhile. */
const WELCOME_WAIT_MS = 500;

/** The views of the Project `open` shows, or null when it shows none, as while no tab is open or while it shows a clone. */
function projectOf(open: OpenTab | null | undefined): ProjectTab | null {
  return open?.tab.kind === "project" ? open.tab : null;
}

/** The views of each open Project, in the order of the strip. */
function projectTabs(): ProjectTab[] {
  return openTabs.flatMap((open) => (open.tab.kind === "project" ? [open.tab] : []));
}

/** The tabs of the clones open, in the order of the strip. */
function cloneTabs(): CloneTab[] {
  return openTabs.flatMap((open) => (open.tab.kind === "clone" ? [open.tab] : []));
}

/**
 * The long operations running. Each shows in the strip of the tabs that show its Repository, and a clone in its tab; an operation
 * no open tab shows, as a clone whose tab closed, in the window's own strip above the status area, whichever tab is in view.
 */
const operations = createRunningOperations(report);

/** Whether the window's own strip shows `running`: no open tab shows its Repository, or the tab of its clone. */
function windowShows({ id, operation }: RunningOperation): boolean {
  return operation.kind === "clone"
    ? !cloneTabs().some((tab) => tab.operation === id)
    : !projectTabs().some((tab) => tab.shows(operation.repository.root));
}

/** What `operation` does as the window's own strip says it, naming its Repository by its whole path. */
function describeInWindow(operation: LongOperation): PathText {
  return describeOperation(operation, operation.kind === "clone" ? null : operation.repository.root);
}

/** The tab in view, while it shows its own views: not under Settings or the Operation Log, nor as the tab of a clone. */
function tabInView(): ProjectTab | null {
  return active !== null && windowView === null && active.tab.kind === "project" ? active.tab : null;
}

/** The progress of the long operations at the right of the Status area's row: those of the tab in view, then the window's own. */
operations.showSlot(element<HTMLElement>("progress-slot"), element<HTMLElement>("window-operations-announcer"), [
  {
    testid: "operations",
    label: t("operationsTitle"),
    shows: (running) => tabInView()?.showsInFoot(running) ?? false,
    describe: (operation) => tabInView()?.describeOperation(operation) ?? describeInWindow(operation),
  },
  { testid: "window-operations", shows: windowShows, describe: describeInWindow },
]);

/** The notifications raised, by id: each shows in the tab of its Project, and one that opens later takes the ones about it. */
const raisedNotifications = new Map<number, Notification>();

/** The notifications removed since this window started listening, so a late read does not bring them back. */
const removedNotifications = new Set<number>();

const navigationBar = createNavigationBar((view) => void showView(view));

/** The question on closing a tab while long operations run in its Project. */
const closeQuestion = createCloseTabDialog();

/** A view of gikli, which belongs to no Project: Settings or the Operation Log. */
type WindowView = "operation-log" | "settings";

/** The window title while each view of gikli shows. */
const WINDOW_VIEW_TITLES: Record<WindowView, StringKey> = {
  "operation-log": "operationLogWindowTitle",
  settings: "settingsWindowTitle",
};

/**
 * The view of gikli laid over the Project's views, or null while the Project's views, the tab of a clone, or the welcome screen
 * show.
 */
let windowView: WindowView | null = null;

/** Whether gikli can use the git it found, as far as it knows. */
let gitUsable = true;

/** Tells the latest view the user asked for from one an earlier request was still loading. */
let viewRequest = 0;

/**
 * Shows `view`: one of the Project's, or the Operation Log or Settings, which are gikli's and are laid over the
 * Project's views. While one of those shows, nothing on screen names a Project or belongs to one: the strip of tabs and the foot
 * of the tab in view give way to it, and the window title names it. Settings show once they are read, so what they show is what
 * is saved.
 */
async function showView(view: View): Promise<void> {
  const request = ++viewRequest;
  if (view === "settings" && windowView !== "settings") {
    try {
      await loadSettings();
      settingsMessages.replaceChildren();
    } catch (error) {
      settingsMessages.replaceChildren(errorView(error));
    }
    if (request !== viewRequest) {
      return;
    }
  }
  windowView = view === "operation-log" || view === "settings" ? view : null;
  settingsPanel.hidden = windowView !== "settings";
  showGitWarning();
  operationLogPanel.hidden = windowView !== "operation-log";
  showStripAndWelcome();
  if (active !== null) {
    active.tab.foot.hidden = windowView !== null;
  }
  // The progress at the right of the Status area's row follows what shows: the tab's operations, or only the window's.
  operations.refresh();
  showWindowTitle();
  if (windowView === "operation-log") {
    operationLogEntries.scrollTop = operationLogEntries.scrollHeight;
  }
  active?.tab.showView(windowView === null ? (view as ProjectView) : null);
  showNoticesInSight();
  // What came about the Project in view shows in its views now.
  if (active !== null && windowView === null && active.unread.size > 0) {
    active.unread.clear();
    markTab(active);
  }
  markView();
}

/** Tells each Project tab whether its notices can be seen, as news folds only once it was: in view, with nothing over it. */
function showNoticesInSight(): void {
  const front = document.visibilityState === "visible" && document.hasFocus() && !isModalOpen();
  for (const open of openTabs) {
    projectOf(open)?.noticesInSight(front && open === active && windowView === null);
  }
}
window.addEventListener("focus", showNoticesInSight);
window.addEventListener("blur", showNoticesInSight);
document.addEventListener("visibilitychange", showNoticesInSight);
onModalsChange(showNoticesInSight);

/**
 * Shows the strip of Project tabs while it has a tab, in view or not yet, and the welcome screen while no tab is in view, which a
 * start that reopens tabs lasts until the one that was in front comes; a view of gikli is laid over both. With no tab, the + of the
 * strip would offer only what the welcome screen does. The menu of the + goes with the strip.
 */
function showStripAndWelcome(): void {
  // A tab that comes into view while gikli starts takes the welcome screen from under the user, and the focus with it.
  const takesFocus = startScreen.handsOverFocus(active !== null, welcomeView.contains(document.activeElement)) ? active : null;
  const shows = startScreen.shows({ tabs: openTabs.length, inView: active !== null, laidOver: windowView !== null });
  projectStrip.hidden = !shows.strip;
  welcomeView.hidden = !shows.welcome;
  // What the welcome screen said goes once a tab takes its place, not as one arrives out of view.
  if (active !== null) {
    welcomeMessages.replaceChildren();
    startScreen.forget();
  }
  if (projectStrip.hidden) {
    addProjectFloating.close();
  }
  takesFocus?.choose.focus();
}

/** Lets the welcome screen show while no tab is in view, before the start ended. */
function allowWelcome(): void {
  if (startScreen.allowWelcome()) {
    showStripAndWelcome();
    void refreshRecentProjects();
  }
}

/** Gives the focus to the tab in view; without one, to Open Folder… on the welcome screen, which shows now if the start still held it. */
function focusTabOrStandIn(): void {
  if (active === null) {
    allowWelcome();
  }
  (active?.choose ?? welcomeOpenFolderButton).focus();
}

/**
 * Sets the window title: the view of gikli that shows, else the name of the tab in view as its tab shows it, else gikli's own
 * name.
 */
function showWindowTitle(): void {
  document.title =
    windowView !== null
      ? t(WINDOW_VIEW_TITLES[windowView])
      : active !== null && openTabs.includes(active)
        ? t("windowTitle", { name: tabName(active) })
        : t("appTitle");
}

/**
 * Leaves the view of gikli that shows for where the user was: the Project that was in view, on the view it was on, or the welcome
 * screen while no tab is open. The focus, when it was in the view, goes to the tab in view, or to Open Folder… on the welcome
 * screen without one, where it goes too when nothing had it.
 */
async function leaveWindowView(): Promise<void> {
  const shown = windowView === "settings" ? settingsPanel : windowView === "operation-log" ? operationLogPanel : null;
  if (shown === null) {
    return;
  }
  const focused = document.activeElement;
  const hadFocus = shown.contains(focused);
  // As after a click on a blank part of the view, which the welcome screen does not leave on nothing.
  const onNothing = active === null && (focused === null || focused === document.body);
  await showView(projectOf(active)?.view ?? "changes");
  if (hadFocus || onNothing) {
    focusTabOrStandIn();
  }
}

for (const id of ["settings-close", "operation-log-close"]) {
  element<HTMLButtonElement>(id).addEventListener("click", () => void leaveWindowView());
}

// Escape leaves a view of gikli too, from anywhere in the window, as its back arrow does.
window.addEventListener("keydown", (event) => {
  if (windowView === null || !isBackEscape(event)) {
    return;
  }
  event.preventDefault();
  void leaveWindowView();
});

/** Marks in the Navigation bar the view in view. */
function markView(): void {
  navigationBar.mark(windowView ?? projectOf(active)?.view ?? null);
}

// Closing the window closes each tab in turn, as closing the tab does, and stops at the first tab that stays: one whose diff edits
// cannot be saved, with the reason on screen, or one where the user keeps a long operation running. That tab comes into view.
// Once every tab closed, operations that cannot be cancelled and run in the window's own strip, which no tab asked about, are asked
// about once more: they go on after gikli closes.
// A form open in a modal dialog closes first, as Cancel does, so that it does not stay over a tab that leaves the view. The core
// keeps the tabs open as the window starts closing, for the next start to open again, unless the window stays.
void getCurrentWindow().onCloseRequested(async (event) => {
  if (closeQuestion.isOpen()) {
    event.preventDefault();
    return;
  }
  closeModals();
  windowClosingNow = true;
  leftWhileClosing.clear();
  // Best-effort, as the record of the tabs is: the window closes all the same.
  await windowClosing().catch(() => undefined);
  // A tab that failed to close stays as one that would not: the core records the tabs again, as the window stays. The folders handed
  // over meanwhile open then.
  const stay = (): void => {
    event.preventDefault();
    windowClosingNow = false;
    leftWhileClosing.clear();
    void windowStays().catch(report);
    void openHandedOverFolders();
  };
  for (const open of [...openTabs]) {
    let closed: boolean;
    try {
      closed = await closeTab(open, true);
    } catch (error) {
      stay();
      report(error, "close-window");
      return;
    }
    if (!closed) {
      stay();
      return;
    }
  }
  // Every tab closed. What the window's own strip still shows, and cannot be cancelled, goes on inside WSL once gikli closes, with
  // nothing to show when it ends: the user decides once more, unless this very closing asked about it already.
  const staying = (): RunningOperation[] =>
    operations.runningShown((running) => windowShows(running) && !running.cancellable && !leftWhileClosing.has(running.id));
  if (staying().length === 0) {
    return;
  }
  let closeToo: boolean;
  try {
    closeToo = await closeQuestion.ask({ about: "window" }, staying, describeInWindow);
  } catch (error) {
    stay();
    report(error, "close-window");
    return;
  }
  if (!closeToo) {
    stay();
  }
});

saveOnChange(useCredentialHelperInput, async (checked) => (await setUseCredentialHelper(checked)).useCredentialHelper);
saveOnChange(cloneSubmodulesInput, async (checked) => (await setCloneSubmodulesRecursively(checked)).cloneSubmodulesRecursively);
saveOnChange(diffLocalSideEditableInput, async (checked) => {
  const saved = await setDiffLocalSideEditable(checked);
  projectTabs().forEach((tab) => tab.refreshDiff());
  return saved.diffLocalSideEditable;
});
saveOnChange(goToNextFileInput, async (checked) => {
  const saved = await setGoToNextFileAfterLastChange(checked);
  projectTabs().forEach((tab) => tab.refreshDiff());
  return saved.goToNextFileAfterLastChange;
});
saveOnChange(warnOnUnusualCommitStateInput, async (checked) => (await setWarnOnUnusualCommitState(checked)).warnOnUnusualCommitState);
saveOnChange(clearCommitMessageInput, async (checked) => (await setClearCommitMessageAfterCommit(checked)).clearCommitMessageAfterCommit);
saveOnChange(showPushDialogInput, async (checked) => (await setShowPushDialogForCommitAndPush(checked)).showPushDialogForCommitAndPush, (shown) => {
  // Only for protected branches narrows the dialog, so it means nothing while the dialog is off.
  showPushDialogOnlyProtectedInput.disabled = !shown;
});
saveOnChange(
  showPushDialogOnlyProtectedInput,
  async (checked) => (await setShowPushDialogOnlyForProtectedBranches(checked)).showPushDialogOnlyForProtectedBranches,
);
saveOnChange(autoUpdateIfPushRejectedInput, async (checked) => (await setAutoUpdateIfPushRejected(checked)).autoUpdateIfPushRejected);
saveOnChange(
  addCherryPickedFromInput,
  async (checked) => (await setAddCherryPickedFromForProtectedBranches(checked)).addCherryPickedFromForProtectedBranches,
);
saveOnChange(stagingModeInput, async (checked) => {
  const saved = await setStagingMode(checked);
  projectTabs().forEach((tab) => tab.refreshChanges());
  return saved.stagingMode;
});

softWrapButton.addEventListener("click", async () => {
  softWrapButton.disabled = true;
  try {
    const saved = await setOperationLogSoftWrap(softWrapButton.getAttribute("aria-pressed") !== "true");
    showSoftWrap(saved.operationLogSoftWrap);
    operationLogMessages.replaceChildren();
  } catch (error) {
    reportIn("operation-log", error);
  } finally {
    softWrapButton.disabled = false;
  }
});

// Why the log could not be cleared shows under its header, until the next action there succeeds.
clearOperationLogButton.addEventListener("click", async () => {
  try {
    await clearOperationLog();
    operationLogMessages.replaceChildren();
  } catch (error) {
    reportIn("operation-log", error);
  }
});

/** The saved path to git the field showed the last time Settings filled it, or null before they first opened. */
let gitPathShownSaved: string | null = null;

/**
 * Shows in the Settings view the settings as they are saved now, except a path to git the user typed and did not save, which
 * stays until it is saved or cleared, so leaving Settings does not lose it.
 */
async function loadSettings(): Promise<void> {
  const current = await settings();
  const gitPath = gitPathOnOpen({ typed: gitPathInput.value, shownSaved: gitPathShownSaved, saved: current.gitPath });
  gitPathInput.value = gitPath.value;
  gitPathShownSaved = current.gitPath ?? "";
  useCredentialHelperInput.checked = current.useCredentialHelper;
  cloneSubmodulesInput.checked = current.cloneSubmodulesRecursively;
  diffLocalSideEditableInput.checked = current.diffLocalSideEditable;
  goToNextFileInput.checked = current.goToNextFileAfterLastChange;
  warnOnUnusualCommitStateInput.checked = current.warnOnUnusualCommitState;
  clearCommitMessageInput.checked = current.clearCommitMessageAfterCommit;
  showPushDialogInput.checked = current.showPushDialogForCommitAndPush;
  showPushDialogOnlyProtectedInput.checked = current.showPushDialogOnlyForProtectedBranches;
  showPushDialogOnlyProtectedInput.disabled = !current.showPushDialogForCommitAndPush;
  autoUpdateIfPushRejectedInput.checked = current.autoUpdateIfPushRejected;
  addCherryPickedFromInput.checked = current.addCherryPickedFromForProtectedBranches;
  stagingModeInput.checked = current.stagingMode;
  showGitTestResult(gitPath.unsaved ? messageInPlace("warning", t("gitPathNotSaved")) : null);
}

/**
 * Says what came of testing or saving the path to git, in a message in place: info for a git gikli can use, warning for one it cannot,
 * error for a test or a save that failed. A text alone is a note in the muted ink, as while the test runs; null says nothing.
 */
function showGitTestResult(said: HTMLElement | string | null): void {
  gitTestResult.replaceChildren(...(said === null ? [] : [said]));
}

/** What came of testing the git at a path, in the words of Settings, where the user tested it. */
function describeTestedGit(git: GitCheck): string {
  switch (git.status) {
    case "ready":
      return t("gitTestWorks", { result: describeGit(git) });
    case "missing":
      return t("gitTestMissing", { executable: git.executable });
    default:
      return describeGit(git);
  }
}

/** The tone that says whether gikli can use `git`. */
function gitTone(git: GitCheck): "info" | "warning" {
  return git.status === "ready" ? "info" : "warning";
}

testGitButton.addEventListener("click", async () => {
  const path = gitPathInput.value.trim();
  if (path === "") {
    showGitTestResult(t("gitPathEmpty"));
    return;
  }
  testGitButton.disabled = true;
  showGitTestResult(t("testingGit"));
  try {
    const git = await testGit(path);
    showGitTestResult(messageInPlace(gitTone(git), describeTestedGit(git)));
  } catch (error) {
    showGitTestResult(errorMessage(error));
  } finally {
    testGitButton.disabled = false;
  }
});

saveGitPathButton.addEventListener("click", async () => {
  const path = gitPathInput.value.trim();
  saveGitPathButton.disabled = true;
  try {
    const git = await setGitPath(path === "" ? null : path);
    gitPathShownSaved = path;
    showGit(git);
    showGitTestResult(messageInPlace(gitTone(git), t("gitPathSaved", { result: describeGit(git) })));
    settingsMessages.replaceChildren();
  } catch (error) {
    showGitTestResult(errorMessage(error));
  } finally {
    saveGitPathButton.disabled = false;
  }
});

openButton.addEventListener("click", () => void openFolderFromDialog());
newRepositoryButton.addEventListener("click", () => void newRepositoryFromDialog());
cloneButton.addEventListener("click", () => void openCloneForm());

/** Asks for a folder, and opens it as a Project in a tab. */
async function openFolderFromDialog(): Promise<void> {
  const folder = await open({ directory: true, title: t("openFolderDialogTitle") });
  if (typeof folder === "string") {
    await openFolder(folder);
  }
}

/** Whether a new Repository is being created, which happens one at a time. */
let creatingRepository = false;

/**
 * Asks for a folder and creates a Repository in it. A Repository inside the Project of the tab in view joins it; any other opens
 * as a Project in a tab.
 */
async function newRepositoryFromDialog(): Promise<void> {
  if (creatingRepository) {
    return;
  }
  const folder = await open({ directory: true, title: t("newRepositoryDialogTitle") });
  if (typeof folder !== "string") {
    return;
  }
  creatingRepository = true;
  clearReport("new-repository");
  newRepositoryButton.disabled = true;
  welcomeNewRepositoryButton.disabled = true;
  try {
    const repository = await createRepository(folder);
    const shown = projectOf(active);
    if (shown === null) {
      await openFolder(repository.root);
      return;
    }
    try {
      // The new Repository comes into view, as one the Repository selector adds.
      shown.show(await addRepository(shown.folder, repository), repository);
    } catch (error) {
      if (!isFailure(error) || error.kind !== "repositoryOutsideProject") {
        throw error;
      }
      await openFolder(repository.root);
    }
  } catch (error) {
    report(error, "new-repository");
  } finally {
    creatingRepository = false;
    newRepositoryButton.disabled = false;
    welcomeNewRepositoryButton.disabled = false;
  }
}

/**
 * The tab of a clone that failed or was cancelled which the clone form open now was filled from, so that the clone it starts takes
 * that tab's place in the strip; null when the form was opened from the +. The form's closing without a clone ends the tie.
 */
let cloneReplacing: OpenTab | null = null;

/** The clone form, in a modal dialog over the window. What the user typed stays until a clone of it starts. */
const cloneModal = modalDialog(cloneDialog, () => {
  cloneReplacing = null;
});

/**
 * Opens the clone form, with the focus on the first of its URL and its folder that is empty. With `replacing`, the tab of a clone
 * that failed or was cancelled, the clone the form starts takes that tab's place: see {@link cloneReplacing}.
 */
async function openCloneForm(replacing: OpenTab | null = null): Promise<void> {
  cloneMessages.replaceChildren();
  cloneReplacing = replacing;
  // The welcome screen it was opened from is gone when a start brought a tab into view meanwhile.
  cloneModal.open(cancelCloneButton, () => active?.choose ?? welcomeOpenFolderButton);
}

/**
 * Opens the clone form filled with the clone of `open`, a tab whose clone failed or was cancelled, instead of what the form held:
 * its URL as the user gave it and the folder it went into. The clone the form starts takes the tab's place.
 */
async function editAndTryAgain(open: OpenTab): Promise<void> {
  if (open.tab.kind !== "clone" || !open.tab.failed || !openTabs.includes(open)) {
    return;
  }
  cloneUrlInput.value = open.tab.url;
  cloneFolderInput.value = open.tab.folder;
  await openCloneForm(open);
  await updateCloneUrlChoice();
}

/** Makes `id` a button of the welcome screen that does `act`: its icon, its name and a line on what it does. */
function welcomeAction(id: string, iconName: IconName, name: StringKey, hint: StringKey, act: () => Promise<void>): void {
  const button = element<HTMLButtonElement>(id);
  const title = document.createElement("span");
  title.className = "welcome-action-name";
  title.textContent = t(name);
  const description = document.createElement("span");
  description.className = "welcome-action-hint";
  description.textContent = t(hint);
  button.replaceChildren(icon(iconName), title, description);
  button.addEventListener("click", () => void act());
}

cancelCloneButton.addEventListener("click", () => cloneModal.close());

// The + offers Open Folder…, Clone… and New Repository… in a menu under it, which closes as one of them is chosen.
addProjectButton.addEventListener("click", () => {
  if (addProjectFloating.isOpen()) {
    addProjectFloating.close();
  } else {
    addProjectFloating.open({ button: addProjectButton });
  }
});
// Except taking a Project out of the Recent Projects, which leaves the menu open on what is left.
addProjectMenu.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  if (button !== null && !button.classList.contains("recent-project-remove")) {
    addProjectFloating.close();
  }
});

cloneUrlInput.addEventListener("input", () => void updateCloneUrlChoice());
cloneFolderInput.addEventListener("input", updateStartClone);
cloneUrlHttpsInput.addEventListener("change", () => chooseCloneUrlForm("https"));
cloneUrlSshInput.addEventListener("change", () => chooseCloneUrlForm("ssh"));

browseCloneFolderButton.addEventListener("click", async () => {
  const folder = await open({ directory: true, title: t("cloneFolderDialogTitle") });
  if (typeof folder === "string") {
    cloneFolderInput.value = folder;
    updateStartClone();
  }
});

clonePanel.addEventListener("submit", (event) => {
  event.preventDefault();
  void clone(cloneUrlInput.value.trim(), cloneFolderInput.value.trim());
});

/**
 * Clones `url` into `folder` in a tab that opens at once, in view and named after the folder, which shows the clone's progress
 * while it runs and becomes the cloned Project once it ends. A clone that fails or is cancelled leaves its tab with why.
 */
async function clone(url: string, folder: string): Promise<void> {
  cloning = true;
  updateStartClone();
  clearReport("clone");
  // The tab knows its clone by the folder its long operation names, which the core resolves.
  let destination: string;
  try {
    destination = await cloneDestination(folder);
  } catch (error) {
    cloning = false;
    updateStartClone();
    // Why it could not start shows in the clone form, unless the user closed it meanwhile.
    if (cloneModal.isOpen()) {
      cloneMessages.replaceChildren(errorView(error));
    } else {
      report(error, "clone");
    }
    return;
  }
  // Closed meanwhile, the clone was cancelled before it started.
  if (!cloneModal.isOpen()) {
    cloning = false;
    updateStartClone();
    return;
  }
  cloneMessages.replaceChildren();
  // The tab of a failed clone the form was filled from, if it is still there: the new tab takes its place in the strip.
  const replaced = cloneReplacing !== null && openTabs.includes(cloneReplacing) ? cloneReplacing : null;
  // The tab takes the place of the clone form, and the focus.
  cloneModal.close();
  const tab = createCloneTab(url, destination, {
    operations,
    place: placeTab,
    close: () => void closeTab(open),
    edit: () => void editAndTryAgain(open),
  });
  const open = addTab(null, tab, replaced === null ? undefined : openTabs.indexOf(replaced));
  chooseTab(open, "changes");
  open.choose.focus();
  if (replaced !== null) {
    // Nothing runs in it, so closing it asks nothing: it is gone, and the new tab, in view, is the one that shows for the clone.
    removeTab(replaced);
  }
  let project: Project;
  try {
    project = await cloneRepository(url, destination);
  } catch (error) {
    endClone(tab);
    // A tab that closed meanwhile, as when the user cancelled the clone to close it, has nothing left to show.
    if (openTabs.includes(open) && open.tab === tab) {
      // The focus goes to its Close button when it was on the tab, or on what the failure took away, as its Cancel.
      const focused = document.activeElement;
      const onTab = focused === document.body || focused === open.choose || tab.body.contains(focused);
      tab.fail(error, active === open && windowView === null && onTab);
      markTab(open);
    }
    return;
  } finally {
    cloning = false;
    updateStartClone();
  }
  endClone(tab);
  // Unless the user started to fill the form again meanwhile.
  if (cloneUrlInput.value.trim() === url && cloneFolderInput.value.trim() === folder) {
    clonePanel.reset();
    await updateCloneUrlChoice();
  }
  // The clone is there whatever happens now: what goes wrong in showing it is no failure of the clone.
  await becomeProject(open, tab, project).catch(report);
}

/**
 * Takes the clone of `tab` as ended, as its command returned: its long operation runs no more, though the event that says so
 * comes on its own way, maybe later.
 */
function endClone(tab: CloneTab): void {
  if (tab.operation !== null) {
    operations.ended(tab.operation);
  }
  closeQuestion.refresh();
  openTabs.forEach((open) => markTab(open));
}

/**
 * Makes `open`, the tab of `clone`, which ended, the tab of `project`, the cloned Project, in its place in the strip. When another
 * tab already shows the Project, as when the user opened its folder meanwhile, that one takes its place. A tab that closed
 * meanwhile stays closed: the clone is in its folder, for the user to open.
 */
async function becomeProject(open: OpenTab, clone: CloneTab, project: Project): Promise<void> {
  if (!openTabs.includes(open) || open.tab !== clone) {
    return;
  }
  // The tab keeps its place among the others: before the first tab after it that has an id, as the core knows only those.
  const after = openTabs.slice(openTabs.indexOf(open) + 1).find((other) => other.id !== null);
  const shown = await tabForProject(project.folder, after?.id ?? null);
  if (!openTabs.includes(open) || open.tab !== clone) {
    if (shown.kind === "new") {
      forgetTab(shown.tab);
    }
    return;
  }
  const hadFocus = open.strip.contains(document.activeElement) || clone.body.contains(document.activeElement);
  const inView = active === open;
  const other = openTabs.find((each) => each.id === shown.tab);
  if (other !== undefined) {
    removeTab(open);
    // As when the user opens the Project again: a close of its tab under way stops.
    if (other.tab.kind === "unopened") {
      becomeProjectTab(other, shown.tab, project, false);
    }
    other.lifecycle.keep();
    projectOf(other)?.show(project);
    if (inView) {
      // Settings or the Operation Log, if one shows, stays.
      chooseTab(other, windowView ?? projectOf(other)?.view ?? "changes");
      if (hadFocus) {
        other.choose.focus();
      }
    }
    return;
  }
  becomeProjectTab(open, shown.tab, project, hadFocus);
}

/**
 * Makes `open`, the tab of a clone that ended or of a Project that did not open, the tab `id` of `project`, in its place in the strip,
 * in view or out of view as it was. With `hadFocus`, the tab takes the focus.
 */
function becomeProjectTab(open: OpenTab, id: number, project: Project, hadFocus: boolean): void {
  const before = open.tab;
  const inView = active === open;
  const start = projectStart(id, project, open.lifecycle);
  // The views of the Project first, so that the tab's stay if they cannot be made.
  const tab = createProjectTab(project, start);
  before.close();
  before.body.remove();
  before.foot.remove();
  open.id = id;
  open.tab = tab;
  placeSelector(open, tab);
  // Its folder may differ from the clone's or the one that did not open, and the names of the other tabs follow it.
  renameTabs();
  // What came about the Project meanwhile, as a hook the cancel of its clone stopped, is news unless the tab shows it now.
  if (!inView || windowView !== null) {
    start.notifications.forEach((notification) => open.unread.add(notification.id));
  }
  // Its tooltip names the Project's folder now, whatever it marks.
  markTab(open, true);
  operations.refresh();
  if (inView) {
    chooseTab(open, windowView ?? "changes");
  }
  if (hadFocus) {
    open.choose.focus();
  }
}

// Whatever went wrong in starting, the welcome screen shows when no tab opened, with the reason.
void start()
  .catch(report)
  .finally(() => {
    startScreen.end();
    void openHandedOverFolders();
    void refreshRecentProjects();
    if (active === null) {
      void showView(windowView ?? "changes");
    }
  });

/**
 * Saves a setting when the user changes `input`, with what `save` says was saved. When it fails, `input` goes back, and why shows
 * under the header of Settings until the next action there succeeds.
 */
function saveOnChange(input: HTMLInputElement, save: (checked: boolean) => Promise<boolean>, saved?: (checked: boolean) => void): void {
  input.addEventListener("change", async () => {
    input.disabled = true;
    try {
      input.checked = await save(input.checked);
      settingsMessages.replaceChildren();
    } catch (error) {
      input.checked = !input.checked;
      reportIn("settings", error);
    } finally {
      input.disabled = false;
      saved?.(input.checked);
    }
  });
}

/** Whether the window is cloning, which it does one at a time: the clone that starts is the one its tab waits for. */
let cloning = false;

/** The forms of the URL in the URL field, once the core has given them. */
let shownCloneUrlForms: CloneUrlForms | null = null;

/** Offers the choice between HTTPS and SSH when the URL has those forms, with the one it is in chosen. */
async function updateCloneUrlChoice(): Promise<void> {
  updateStartClone();
  const url = cloneUrlInput.value.trim();
  const forms = url === "" ? null : await cloneUrlForms(url);
  // The user typed on while the core answered: the answer to what they typed last counts.
  if (url !== cloneUrlInput.value.trim()) {
    return;
  }
  shownCloneUrlForms = forms;
  cloneUrlHttpsInput.disabled = cloneUrlSshInput.disabled = forms === null;
  cloneUrlHttpsInput.checked = forms?.https === url;
  cloneUrlSshInput.checked = forms?.ssh === url;
}

/** Puts the chosen form of the URL in the URL field. */
function chooseCloneUrlForm(form: keyof CloneUrlForms): void {
  if (shownCloneUrlForms !== null) {
    cloneUrlInput.value = shownCloneUrlForms[form];
  }
}

/** A clone takes a URL and a folder, and can start once nothing else is cloning here. */
function updateStartClone(): void {
  startCloneButton.disabled = cloning || cloneUrlInput.value.trim() === "" || cloneFolderInput.value.trim() === "";
}

/** Applies one event from the core to this window, or gives it to what in it the event is about. */
function handleCoreEvent(event: CoreEvent): void {
  switch (event.event) {
    case "operationLogged":
      appendLogEntry(event.payload);
      break;
    case "operationLogCleared":
      clearLogEntries(event.payload.before);
      break;
    case "operationLogActionChanged":
      // The list shows nothing of actions, so there is nothing to draw again.
      logEntries.changeAction(event.payload);
      break;
    case "notificationRaised": {
      raisedNotifications.set(event.payload.id, event.payload);
      const open = tabOf(event.payload.project);
      projectOf(open)?.handle(event);
      // Its tab marks it until the user brings the Project's views into view: Settings or the Operation Log may
      // hide them in the tab in view too.
      if (open !== undefined && (open !== active || windowView !== null)) {
        open.unread.add(event.payload.id);
        markTab(open);
      }
      break;
    }
    case "notificationChanged":
      if (raisedNotifications.has(event.payload.id)) {
        raisedNotifications.set(event.payload.id, event.payload);
      }
      projectOf(tabOf(event.payload.project))?.handle(event);
      break;
    case "notificationRemoved":
      removedNotifications.add(event.payload.id);
      raisedNotifications.delete(event.payload.id);
      openTabs.forEach((open) => {
        projectOf(open)?.handle(event);
        if (open.unread.delete(event.payload.id)) {
          markTab(open);
        }
      });
      break;
    case "operationProgress":
    case "operationHook":
      operations.handle(event);
      break;
    // The question on closing a tab follows the operations it is about, and the tabs that show their Repositories turn.
    case "operationStarted":
      operations.handle(event);
      // A clone the window started shows in its tab, which waits for it.
      if (event.payload.operation.kind === "clone") {
        const { folder } = event.payload.operation;
        cloneTabs()
          .find((tab) => tab.operation === null && tab.folder === folder)
          ?.claim(event.payload.id);
        operations.refresh();
      }
      closeQuestion.refresh();
      openTabs.forEach((open) => markTab(open));
      break;
    case "operationFinished":
      operations.handle(event);
      projectTabs().forEach((tab) => tab.handle(event));
      closeQuestion.refresh();
      openTabs.forEach((open) => markTab(open));
      break;
    // Each tab ignores the Repositories it does not show.
    case "filesChanged":
      projectTabs().forEach((tab) => tab.handle(event));
      break;
    // One dialog of conflicts is enough: in the tab in view if it shows the Repository, else in the first that does.
    case "conflictsLeft": {
      const root = event.payload.repository.root;
      const inView = projectOf(active);
      const showing = inView?.shows(root) ? inView : projectTabs().find((tab) => tab.shows(root));
      showing?.handle(event);
      break;
    }
    case "promptRaised":
      showPrompt(event.payload);
      break;
    case "promptClosed":
      closePrompt(event.payload.id);
      break;
  }
}

async function start(): Promise<void> {
  // Listen first, then read what the core already holds: nothing happens between the two unseen.
  // What an event removed while the reads ran stays removed.
  await onCoreEvent(handleCoreEvent);
  await onFolderHandedOver(() => void openHandedOverFolders());
  const [current, logged, raised, running, waiting] = await Promise.all([
    settings(),
    operationLog(),
    notifications(),
    runningOperations(),
    pendingPrompts(),
  ]);
  waiting.forEach(showPrompt);
  showSoftWrap(current.operationLogSoftWrap);
  takeKeptPanes(current);
  mergeLogEntries(logged);
  // No tab is open yet: the notifications wait for the tab of their Project.
  for (const notification of raised) {
    if (!removedNotifications.has(notification.id) && !raisedNotifications.has(notification.id)) {
      raisedNotifications.set(notification.id, notification);
    }
  }
  operations.merge(running);
  openTabs.forEach((open) => markTab(open));
  showGit(await checkGit());
  // Even without a usable git, a folder under \\wsl$ opens with the git of its distribution;
  // any other folder reports why it cannot open.
  addProjectButton.disabled = false;
  window.setTimeout(allowWelcome, WELCOME_WAIT_MS);
  // The folder given at startup opens alone; without one, the tabs open when gikli last closed open again.
  const startup = await startupTabs();
  if (startup.kind === "folder") {
    await openFolder(startup.folder);
  } else {
    await reopenTabs(startup.tabs, startup.front);
  }
}

/** Shows the git gikli uses. */
function showGit(git: GitCheck): void {
  gitUsable = git.status === "ready";
  const said = describeGit(git);
  gitStatus.replaceChildren(gitUsable ? said : messageInPlace("warning", said));
  // A git gikli cannot use is said over every view, not only in Settings, with the way there.
  gitWarning.replaceChildren(...(gitUsable ? [] : [messageInPlace("warning", said, messageActions(openSettingsButton()))]));
  showGitWarning();
}

/** Says over every view that gikli cannot use git, but in Settings, which say it themselves. */
function showGitWarning(): void {
  gitWarning.hidden = gitUsable || windowView === "settings";
}

/** The button that opens Settings from what says git cannot be used, on the path to git, where the user puts it right. */
function openSettingsButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.testid = "git-warning-settings";
  button.textContent = t("openSettings");
  button.addEventListener("click", async () => {
    await showView("settings");
    // The message goes, and the button that had the focus with it.
    if (windowView === "settings") {
      gitPathInput.focus();
    }
  });
  return button;
}

/** The git gikli found or tested: its version, or what is wrong with it. */
function describeGit(git: GitCheck): string {
  switch (git.status) {
    case "ready":
      return t(git.source === "wsl" ? "gitReadyWsl" : "gitReady", { version: formatVersion(git.version) });
    case "tooOld":
      return t("gitTooOld", {
        version: formatVersion(git.version),
        minimum: formatVersion(git.minimum),
        executable: git.executable,
      });
    case "unrecognized":
      return t("gitUnrecognized", { executable: git.executable });
    case "missing":
      return t("gitMissing", { executable: git.executable });
    case "notFound":
      return t("gitNotFound", { minimum: formatVersion(git.minimum) });
  }
}

/**
 * Opens `folder` as a Project, in a new tab or in the tab that already shows it. When it cannot, the reason shows, with `offer` under
 * it if given.
 */
async function openFolder(folder: string, offer?: FailureOffer): Promise<void> {
  clearReport("open-folder");
  let project: Project;
  try {
    project = await openProject(folder);
  } catch (error) {
    report(error, "open-folder", () => void openFolder(folder, offer), offer);
    return;
  }
  await showInItsTab(project);
}

/**
 * Whether the window is closing, closing each tab in turn: a folder handed over meanwhile waits, as its tab would come after the tabs
 * closing goes through.
 */
let windowClosingNow = false;

/**
 * The long operations that cannot be cancelled which the user chose to leave running as the closing of the window asked about the
 * tab that shows them: the closing does not ask about them again once their tabs are gone.
 */
const leftWhileClosing = new Set<number>();

/** The opening of the folders handed over so far, which those handed over later wait for, so they open in the order they came. */
let handOvers: Promise<void> = Promise.resolve();

/**
 * Opens the folders later launches of gikli handed over, in the order they came, each as Open Folder… opens a folder: in a new tab, or
 * in the tab that already shows it. Until what the window opens as it starts has opened, they wait, and open after it; while the window closes, they wait
 * until it stays.
 */
function openHandedOverFolders(): Promise<void> {
  handOvers = handOvers.then(openWaitingHandOvers).catch(report);
  return handOvers;
}

async function openWaitingHandOvers(): Promise<void> {
  if (!startScreen.ended || windowClosingNow) {
    return;
  }
  const folders = await handedOverFolders();
  if (folders.length === 0) {
    return;
  }
  for (const folder of folders) {
    // The core gave every folder waiting at once: one that fails leaves the others to open.
    try {
      // Settings and the Operation Log give way first, as Open Folder… is not there, so why a folder does not open shows where it
      // would.
      await leaveWindowView();
      await openFolder(folder);
    } catch (error) {
      report(error);
    }
  }
  // The window came to the front with the focus where it was, which the tab that left the view may hide: it goes to the tab in view.
  // An element in a hidden part of the page has no boxes.
  const focused = document.activeElement;
  if (focused === null || focused === document.body || focused.getClientRects().length === 0) {
    focusTabOrStandIn();
  }
}

/**
 * Opens the Recent Project at `folder` as Open Folder… opens a folder. When it cannot, the reason shows with the offer to take it
 * out of the Recent Projects, as its folder may be gone.
 */
async function openRecentProject(folder: string): Promise<void> {
  await openFolder(folder, {
    label: t("removeFailedRecentProject"),
    testId: "remove-failed-recent-project",
    act: async () => {
      await removeRecentProject(folder);
      void refreshRecentProjects();
      return t("recentProjectRemoved", { name: folderName(folder) });
    },
  });
}

/** Takes the Project at `folder` out of the Recent Projects, from its entry in the menu of the + or on the welcome screen. */
async function takeOutOfRecentProjects(folder: string): Promise<void> {
  clearReport("remove-recent-project");
  try {
    await removeRecentProject(folder);
  } catch (error) {
    report(error, "remove-recent-project");
  }
  await refreshRecentProjects();
}

/** How many reads of the Recent Projects were asked for: only the last one asked shows, whatever order they end in. */
let recentProjectsReads = 0;

/**
 * Reads the Recent Projects again and shows them in the menu of the + and on the welcome screen, as after a Project opened in a tab,
 * a tab closed, or the user took one out.
 */
async function refreshRecentProjects(): Promise<void> {
  const read = ++recentProjectsReads;
  let folders: string[];
  try {
    folders = await recentProjects();
  } catch (error) {
    report(error, "read-recent-projects");
    return;
  }
  if (read !== recentProjectsReads) {
    return;
  }
  showRecentProjects(recentProjectsMenu, "div", folders);
  showRecentProjects(welcomeRecentProjects, "li", folders);
}

/**
 * Shows `folders`, the Recent Projects, in `section`, a row `rowTag` for each, and hides it when there are none. The focus, when it
 * was on a row, goes to the row now in its place, or the one before; with none left, to the first action after them.
 */
function showRecentProjects(section: HTMLElement, rowTag: "div" | "li", folders: string[]): void {
  const list = section.querySelector<HTMLElement>(".recent-projects-list");
  if (list === null) {
    return;
  }
  const inMenu = addProjectMenu.contains(section);
  const focusedAt = [...list.children].findIndex((row) => row.contains(document.activeElement));
  // Kept inside the menu while the row that has it goes, so the menu does not take it for the focus leaving it.
  if (focusedAt !== -1 && inMenu) {
    addProjectMenu.focus();
  }
  list.replaceChildren(...folders.map((folder) => recentProjectRow(rowTag, folder, inMenu)));
  section.hidden = folders.length === 0;
  if (focusedAt === -1) {
    return;
  }
  const next = list.children[Math.min(focusedAt, folders.length - 1)]?.querySelector<HTMLButtonElement>(".recent-project-open");
  const after = inMenu
    ? addProjectMenu.querySelector<HTMLButtonElement>(":scope > button:not(:disabled)")
    : welcomeOpenFolderButton;
  (next ?? after)?.focus();
}

/**
 * The row of the Recent Project at `folder`: a button that opens it, with its folder name as its tab shows it and its whole path,
 * and one that takes it out of the Recent Projects. In the menu of the +, both are items of the menu.
 */
function recentProjectRow(rowTag: "div" | "li", folder: string, inMenu: boolean): HTMLElement {
  const name = folderName(folder);
  const row = document.createElement(rowTag);
  row.className = "recent-project";
  row.dataset.testid = "recent-project";
  row.dataset.folder = folder;
  const open = document.createElement("button");
  open.type = "button";
  open.className = "recent-project-open";
  open.dataset.testid = "recent-project-open";
  open.title = folder;
  // At its right, so it never covers the rows under it.
  open.dataset.tooltipSide = "right";
  const nameText = document.createElement("span");
  nameText.className = "recent-project-name";
  nameText.textContent = name;
  const pathText = document.createElement("span");
  pathText.className = "recent-project-path";
  pathText.textContent = folder;
  open.append(nameText, pathText);
  open.addEventListener("click", () => void openRecentProject(folder));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "recent-project-remove";
  remove.dataset.testid = "recent-project-remove";
  iconButton(remove, "x", t("removeRecentProject", { name }));
  remove.addEventListener("click", () => void takeOutOfRecentProjects(folder));
  if (inMenu) {
    open.setAttribute("role", "menuitem");
    remove.setAttribute("role", "menuitem");
  }
  row.append(open, remove);
  return row;
}

/** Tells the core the tab `id` closed, and shows its Project among the Recent Projects once it has. */
function forgetTab(id: number): void {
  tabClosed(id)
    .then(() => refreshRecentProjects())
    .catch(report);
}

/** Shows `project` in the tab the core says shows it: the one that already does, brought forward, or a new one. */
async function showInItsTab(project: Project): Promise<void> {
  let shown: TabForProject;
  try {
    shown = await tabForProject(project.folder);
  } catch (error) {
    report(error, "open-folder");
    return;
  }
  // A tab the core knows and the window does not, as after the page loaded again, is created as a new one.
  const open = openTabs.find((other) => other.id === shown.tab);
  // It moved first among the Recent Projects, where it shows once its tab closes.
  void refreshRecentProjects();
  if (open === undefined) {
    // The Project the user opened comes into view, even from Settings.
    chooseTab(addProjectTab(shown.tab, project), "changes");
    return;
  }
  // A tab whose Project did not open becomes the Project's, as it opened now.
  if (open.tab.kind === "unopened") {
    becomeProjectTab(open, shown.tab, project, false);
  }
  // Opening it again settles a close under way: what its actions held while it was closing applies now that it stays.
  open.lifecycle.keep();
  projectOf(open)?.show(project);
  chooseTab(open);
}

/**
 * Opens again the Project of `open`, which did not open, as Try Again in its tab asks: the tab becomes the Project's, in view or out
 * of view as it was, or says why it still did not open.
 */
async function openUnopened(open: OpenTab): Promise<void> {
  const tab = open.tab;
  if (tab.kind !== "unopened") {
    return;
  }
  let project: Project;
  try {
    project = await openProject(tab.folder);
  } catch (error) {
    // Unless the tab closed or opened meanwhile.
    if (open.tab === tab) {
      tab.fail(error, () => void openUnopened(open));
    }
    return;
  }
  if (!openTabs.includes(open) || open.tab !== tab || open.id === null) {
    return;
  }
  // It moved first among the Recent Projects, where it shows once its tab closes.
  void refreshRecentProjects();
  // Try Again, disabled while it tried, may have let the focus go to the page.
  const focused = document.activeElement;
  const lost = focused === null || focused === document.body;
  becomeProjectTab(open, open.id, project, tab.body.contains(focused) || (lost && active === open && windowView === null));
}

/**
 * The tabs a start reopens while their Projects still open, which place each tab added meanwhile in the strip; null once every one of
 * them opened or failed to.
 */
let reopening: ReopenedTabs | null = null;

/**
 * Brings a reopened tab into view in place of the welcome screen, with why something the user did there meanwhile failed, unless
 * what it offered is done already.
 */
function bringReopenedIntoView(open: OpenTab): void {
  const said = welcomeMessages.querySelector('.message[data-tone="error"]') === null ? null : startScreen.takeSaid();
  chooseTab(open, "changes");
  if (said !== null) {
    report(...said);
  }
}

/**
 * Opens `tabs`, the Project tabs open when gikli last closed, or those the core holds as the page loads again, their Projects opening
 * at once: each tab is added as soon as its Project opens, in the place the record gives it among the tabs added, so it marks what
 * happens in it; a Project that does not open gets the tab that says why, in its place. A tab the user opens meanwhile goes after
 * them, as in the core's record. The tab `front`, or the first one, comes into view as soon as it is added, unless the user brought
 * another into view before.
 */
async function reopenTabs(tabs: OpenProjectTab[], front: number | null): Promise<void> {
  const reopened = new ReopenedTabs(tabs.map((each) => each.tab), front);
  reopening = reopened;
  const added: OpenTab[] = [];
  const reopen = async (each: OpenProjectTab): Promise<void> => {
    const opening = await openProject(each.folder).then((project) => ({ project }), (error: unknown) => ({ error }));
    // The user opened its Project meanwhile, in its tab.
    if (openTabs.some((other) => other.id === each.tab)) {
      return;
    }
    const open =
      "project" in opening
        ? addProjectTab(each.tab, opening.project)
        : addUnopenedTab(each, opening.error);
    added.push(open);
    if (active === null && reopened.comesIntoView(each.tab)) {
      bringReopenedIntoView(open);
    }
  };
  const results = await Promise.allSettled(tabs.map(reopen));
  reopening = null;
  const failed = results.find((result) => result.status === "rejected");
  if (failed !== undefined) {
    // The core holds every tab from the start: those the window could not add go, or they would open again at every start unseen.
    for (const each of tabs) {
      if (!openTabs.some((other) => other.id === each.tab)) {
        void tabClosed(each.tab).catch(() => undefined);
      }
    }
  }
  // The tab that was to come into view was not added, or closed: the first one added does.
  const first = openTabs.find((open) => added.includes(open));
  if (active === null && first !== undefined) {
    bringReopenedIntoView(first);
  }
  if (failed !== undefined) {
    throw failed.reason;
  }
}

/** Adds the tab of `reopened`, whose Project did not open with `error`, out of view. */
function addUnopenedTab(reopened: OpenProjectTab, error: unknown): OpenTab {
  const open: OpenTab = addTab(
    reopened.tab,
    createUnopenedTab(reopened.folder, error, { place: placeTab, retry: () => void openUnopened(open) }, () => void openUnopened(open)),
  );
  return open;
}

/** The open tab that shows the Project at `folder`, if any. */
function tabOf(folder: string): OpenTab | undefined {
  return openTabs.find((open) => projectOf(open)?.folder === folder);
}

/** Puts the views of a tab in the page, out of view: `body` where the views of the window's body go, and `foot` at its foot. */
function placeTab(body: HTMLElement, foot: HTMLElement): void {
  body.hidden = true;
  foot.hidden = true;
  windowBody.append(body);
  windowFoot.append(foot);
}

/** Adds the tab `id` of `project`, out of view. */
function addProjectTab(id: number, project: Project): OpenTab {
  const lifecycle = tabLifecycle();
  return addTab(id, createProjectTab(project, projectStart(id, project, lifecycle)), undefined, lifecycle);
}

/** What the views of `project` start with in the tab `id`: the notifications raised about it, and what they need of the window. */
function projectStart(id: number, project: Project, lifecycle: TabLifecycle): ProjectTabStart {
  return {
    lifecycle,
    notifications: [...raisedNotifications.values()].filter((notification) => notification.project === project.folder),
    place: placeTab,
    viewChanged: () => {
      if (active !== null && active.id === id) {
        markView();
      }
    },
    shownElsewhere: (root) => openTabs.some((other) => other.id !== id && projectOf(other)?.shows(root) === true),
    operations,
    // Until the tab is among the open ones, as while it is created, it is marked once it is.
    stateChanged: () => {
      const created = openTabs.find((other) => other.id === id);
      if (created !== undefined) {
        markTab(created);
      }
    },
    repositoriesChanged: showLogFilter,
  };
}

/**
 * Adds the tab `id` that shows `tab`, the views of a Project, a clone or a Project that did not open, out of view: at the end of the
 * strip, or while the tabs of a start reopen, where they place it, or, with `at`, at that place of the strip. The views of a
 * Project come with the `lifecycle` they were created with.
 */
function addTab(id: number | null, tab: ProjectTab | CloneTab | UnopenedTab, at?: number, lifecycle = tabLifecycle()): OpenTab {
  const strip = document.createElement("div");
  strip.className = "project-tab";
  strip.dataset.testid = "project-tab";
  strip.setAttribute("role", "presentation");
  const choose = document.createElement("button");
  choose.type = "button";
  choose.className = "project-tab-choose";
  choose.dataset.testid = "project-tab-choose";
  choose.setAttribute("role", "tab");
  choose.setAttribute("aria-selected", "false");
  choose.setAttribute("aria-keyshortcuts", "Delete");
  choose.tabIndex = -1;
  const name = document.createElement("span");
  name.className = "project-tab-name";
  name.dataset.testid = "project-tab-name";
  const marker = document.createElement("span");
  marker.className = "project-tab-marker";
  marker.dataset.testid = "project-tab-marker";
  marker.hidden = true;
  choose.append(name, marker);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "project-tab-close";
  close.dataset.testid = "project-tab-close";
  // The tab is one stop of the Tab key; Delete closes it from the keyboard.
  close.tabIndex = -1;
  strip.append(choose, close);
  const place = at ?? reopening?.place(id, openTabs.map((other) => other.id)) ?? openTabs.length;
  tabStrip.insertBefore(strip, openTabs[place]?.strip ?? null);
  const open: OpenTab = { id, tab, strip, choose, name, close, marker, unread: new Set(), lifecycle };
  openTabs.splice(place, 0, open);
  if (tab.kind === "project") {
    placeSelector(open, tab);
  }
  showStripAndWelcome();
  // Its name, and the names of the tabs whose folder name it shares; the title of a prompt from one of its Repositories, and the
  // window title, follow.
  renameTabs();
  // Its tooltip, until it marks something, is the whole path of its folder.
  choose.title = tab.folder;
  markTab(open);
  // A long operation in a Repository the tab shows leaves the window's strip for the tab's.
  operations.refresh();
  choose.addEventListener("click", () => chooseTab(open));
  close.addEventListener("click", () => void closeTab(open));
  // The middle button closes a tab, as in other tabbed apps, but not on its Repository selector; pressing it does not start the
  // browser's autoscroll.
  strip.addEventListener("mousedown", (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });
  strip.addEventListener("auxclick", (event) => {
    if (event.button === 1) {
      event.preventDefault();
      if (!(event.target instanceof Node && projectOf(open)?.selector.view.contains(event.target))) {
        void closeTab(open);
      }
    }
  });
  return open;
}

/**
 * Puts the Repository selector of `tab`, the views `open` shows, in its tab, between its name and its close button, and its list
 * right after the row of tabs, which scrolls and fades and would cut it off.
 */
function placeSelector(open: OpenTab, tab: ProjectTab): void {
  open.strip.insertBefore(tab.selector.view, open.close);
  tabStrip.after(tab.selector.menu);
}

/** The name the tab of `open` shows, which the window title, its close button and the question on closing it use too. */
function tabName(open: OpenTab): string {
  const name = tabNames.get(open);
  return name === undefined ? folderName(open.tab.folder) : displayText(name);
}

/** The name the open tab of `folder` shows, or its folder name when no open tab is of it. */
function nameOfFolder(folder: string): string {
  const open = openTabs.find((each) => each.tab.folder === folder);
  return open === undefined ? folderName(folder) : tabName(open);
}

/**
 * Names each open tab after the folder of what it shows, with as much of the path as tells it from the other open tabs
 * ({@link displayNames}). Called whenever a tab opens or closes or one changes folder, so closing `fork/gikli` turns `work/gikli`
 * back into `gikli`. The window title and the title of each prompt shown follow.
 */
function renameTabs(): void {
  const names = displayNames(openTabs.map((open) => open.tab.folder));
  tabNames.clear();
  openTabs.forEach((open, index) => {
    tabNames.set(open, names[index]!);
    nameTab(open, names[index]!);
  });
  showWindowTitle();
  renamePrompts();
  tabOverflow.changed();
  // The tabs the filter of the Operation Log offers are the ones that open, close or become a Project.
  showLogFilter();
}

/**
 * Writes `name` in the tab of `open`, in its text, in the accessible name of its button and in the label of its close button. The
 * parent folders go in a part of their own, which narrows with an ellipsis when the name does not fit while the folder name stays
 * whole. The tooltip, which holds the whole path, is the marker's to set.
 */
function nameTab(open: OpenTab, name: DisplayName): void {
  open.strip.dataset.folder = open.tab.folder;
  const text = displayText(name);
  const written = JSON.stringify([text, name.parent]);
  if (writtenNames.get(open) === written) {
    return;
  }
  writtenNames.set(open, written);
  const parts: HTMLElement[] = [];
  if (name.parent !== "") {
    const parent = document.createElement("span");
    parent.className = "project-tab-name-parent";
    parent.textContent = name.parent;
    parts.push(parent);
  }
  const folder = document.createElement("span");
  folder.className = "project-tab-name-folder";
  // The separator goes with the folder name, so that a narrowed parent ends in its ellipsis right before it.
  folder.textContent = name.separator + name.folder;
  parts.push(folder);
  open.name.replaceChildren(...parts);
  // The two parts are blocks of a row, which a screen reader would read apart.
  open.choose.setAttribute("aria-label", text);
  open.close.dataset.tooltipNamed = text;
  iconButton(open.close, "x", t("closeProjectTab", { name: text }));
}

/**
 * The long operations running in what `open` shows: its clone, or those in the Repositories of its Project. With `alone`, only
 * those no other open tab shows.
 */
function runningIn(open: OpenTab, alone = false): RunningOperation[] {
  const tab = open.tab;
  if (tab.kind === "clone") {
    return tab.running === undefined ? [] : [tab.running];
  }
  if (tab.kind === "unopened") {
    return [];
  }
  return operations.runningIn(
    (root) => tab.shows(root) && !(alone && openTabs.some((other) => other !== open && projectOf(other)?.shows(root) === true)),
  );
}

/**
 * What a tab marks about its Project, the first that holds by priority, and the text its tooltip adds for it. `attention` is for the
 * markers drawn as the `warning-ink` dot, which the button of the tabs the row hides carries too while one of them has it.
 */
const MARKERS = [
  { marker: "running", text: "projectTabRunning", attention: false, holds: (open: OpenTab) => runningIn(open).length > 0 },
  { marker: "cloneFailed", text: "projectTabCloneFailed", attention: true, holds: (open: OpenTab) => open.tab.kind === "clone" && open.tab.failed },
  { marker: "notOpened", text: "projectTabNotOpened", attention: true, holds: (open: OpenTab) => open.tab.kind === "unopened" },
  {
    marker: "operationInProgress",
    text: "projectTabOperationInProgress",
    attention: true,
    holds: (open: OpenTab) => projectOf(open)?.state.operationInProgress === true,
  },
  { marker: "notification", text: "projectTabNotification", attention: true, holds: (open: OpenTab) => open.unread.size > 0 },
  { marker: "changes", text: "projectTabChanges", attention: false, holds: (open: OpenTab) => projectOf(open)?.state.changes === true },
] as const satisfies readonly { marker: string; text: StringKey; attention: boolean; holds: (open: OpenTab) => boolean }[];

/** What `open` marks about its Project now, if anything: the tab and the menu of every tab both show it. */
function shownMarker(open: OpenTab): (typeof MARKERS)[number] | undefined {
  return MARKERS.find(({ holds }) => holds(open));
}

/** The tooltip of the tab of `open`: its whole folder, and in words what its marker says. */
function tabTitle(open: OpenTab, shown = shownMarker(open)): string {
  const folder = open.tab.folder;
  return shown === undefined ? folder : t(shown.text, { folder });
}

/**
 * Marks on the tab of `open` what happens in its Project: a spinner while a long operation runs there, or its clone; else a dot for
 * a clone that failed, a Project that did not open, an Operation in progress or a notification that came while the tab was out of
 * view; else a ring for uncommitted changes. Its tooltip says which.
 */
function markTab(open: OpenTab, again = false): void {
  const shown = shownMarker(open);
  // The tooltip follows the marker alone: a title set again while the pointer rests on the tab would bring the system's own. With
  // `again`, as when the tab names another folder, it is set anyway.
  if (!again && open.marker.dataset.marker === shown?.marker) {
    return;
  }
  open.choose.title = tabTitle(open, shown);
  showMarker(open.marker, shown?.marker ?? null);
  tabOverflow.changed();
}

/**
 * The button that shows while the row of tabs hides some, and the menu of every open Project it opens. It shows what each tab
 * marks as the tab does, and chooses a tab as the arrow keys do.
 */
const tabOverflow = createTabOverflow<OpenTab>(
  { row: tabStrip, button: element<HTMLButtonElement>("tab-overflow"), menu: element<HTMLElement>("tab-overflow-menu") },
  {
    tabs: () =>
      openTabs.map((open) => {
        const shown = shownMarker(open);
        return {
          key: open,
          strip: open.strip,
          name: tabName(open),
          title: tabTitle(open, shown),
          marker: shown?.marker ?? null,
          attention: shown?.attention === true,
          inView: open === active,
        };
      }),
    choose: (open) => {
      // The tab in view is only scrolled to; any other comes into view, which scrolls the row to it too.
      if (open === active) {
        open.strip.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else {
        chooseTab(open);
      }
      open.choose.focus();
    },
    focusTabInView: () => active?.choose.focus(),
  },
);

/**
 * Brings `open` into view, on `view`, or on the view the user left it on, even from Settings. The core takes it as the tab in front,
 * which the next start brings to the front; the tab of a clone, which has no Project yet, leaves the one the core knows.
 */
function chooseTab(open: OpenTab, view: View = projectOf(open)?.view ?? "changes"): void {
  active = open;
  if (open.id !== null) {
    void tabInFront(open.id).catch(report);
  }
  for (const other of openTabs) {
    const shown = other === open;
    other.tab.body.hidden = !shown;
    other.tab.foot.hidden = !shown;
    other.choose.setAttribute("aria-selected", String(shown));
    other.choose.tabIndex = shown ? 0 : -1;
    if (!shown) {
      // Its views stay as they are, for when it comes back into view.
      other.tab.showView(null);
    }
  }
  // The progress at the right of the Status area's row shows the operations of the tab in view.
  operations.refresh();
  open.strip.scrollIntoView({ block: "nearest", inline: "nearest" });
  tabOverflow.changed();
  // A clone has no views of a Project yet.
  navigationBar.showProjectViews(open.tab.kind === "project");
  void showView(view);
}

/**
 * Closes `open` once its diff edits are saved and, when long operations run in its Project, once the user chose to cancel them;
 * the tab next to it comes into view, or the welcome screen after the last one. When the edits cannot be saved the tab stays, in
 * view, with the reason in its diff; when the user keeps the operations running, it stays too. With `inView`, as when the window
 * closes, the tab comes into view before the question, so the user sees what it is about. Says whether the tab closed. What its
 * lifecycle decides is in `tab-lifecycle.ts`: a second close joins the first, and opening its Project again keeps it.
 */
function closeTab(open: OpenTab, inView = false): Promise<boolean> {
  return open.lifecycle.requestClose<RunningOperation>({
    ready: async () => {
      if (open.tab.kind === "project" && !(await open.tab.saveEdits())) {
        chooseTab(open, "changes");
        return false;
      }
      // A clone that has just started is asked about once its operation is here, which takes a moment.
      if (open.tab.kind === "clone") {
        await open.tab.started;
      }
      return true;
    },
    // An operation in a Repository another open tab shows stays in sight there, so closing this tab leaves it be.
    running: () => runningIn(open, true),
    ask: (running) => {
      if (inView && active !== open) {
        chooseTab(open);
      }
      const question: CloseQuestion = { about: "tab", name: tabName(open), closingWindow: windowClosingNow };
      return closeQuestion.ask(question, running, (operation) => open.tab.describeOperation(operation));
    },
    leave: (operation) => {
      if (windowClosingNow) {
        leftWhileClosing.add(operation.id);
      }
    },
    cancel: (operation) => operations.cancel(operation.id),
    failed: report,
    remove: () => removeTab(open),
  });
}

/**
 * Takes `open` out of the window, as it closes: the tab next to it comes into view, or the welcome screen after the last one,
 * and takes the focus when the tab had it. The strip goes with the last tab, so what had the focus in it loses it too.
 */
function removeTab(open: OpenTab): void {
  const index = openTabs.indexOf(open);
  const focused = document.activeElement;
  // As from the Close button of a clone that failed.
  const menu = projectOf(open)?.selector.menu;
  const parts = [open.strip, open.tab.body, open.tab.foot, ...(menu === undefined ? [] : [menu])];
  const hadFocus = parts.some((part) => part.contains(focused));
  const goesWithStrip = hadFocus || projectStrip.contains(focused);
  openTabs.splice(index, 1);
  showStripAndWelcome();
  // What its views end with from now on is dropped, as what they held while it was closing is.
  open.lifecycle.closed();
  open.tab.close();
  open.strip.remove();
  open.tab.body.remove();
  open.tab.foot.remove();
  if (open.id !== null) {
    forgetTab(open.id);
  }
  // A long operation that ran in its Repositories, as one that still ends after its cancel, shows in the window's strip.
  operations.refresh();
  // The tabs that shared its folder name are named by it alone again, and a prompt that named it names its folder.
  renameTabs();
  if (active !== open) {
    // The only tab, closed before it came into view, as a start reopens them.
    if (openTabs.length === 0 && goesWithStrip) {
      focusTabOrStandIn();
    }
    return;
  }
  active = null;
  const next = openTabs[index] ?? openTabs[index - 1];
  if (next !== undefined) {
    // Settings or the Operation Log, if one shows, stays.
    chooseTab(next, windowView ?? projectOf(next)?.view ?? "changes");
    if (hadFocus) {
      next.choose.focus();
    }
    return;
  }
  navigationBar.showProjectViews(false);
  void showView(windowView ?? "changes");
  if (goesWithStrip) {
    focusTabOrStandIn();
  }
}

// A mouse wheel turns the row of tabs sideways once there are more than fit, as it has no scrollbar.
tabStrip.addEventListener(
  "wheel",
  (event) => {
    if (event.deltaX === 0 && event.deltaY !== 0 && tabStrip.scrollWidth > tabStrip.clientWidth) {
      event.preventDefault();
      tabStrip.scrollLeft += event.deltaY;
    }
  },
  { passive: false },
);

// The tabs are one stop of the Tab key, on the tab in view: the arrow keys, Home and End choose another, and Delete closes it.
tabStrip.addEventListener("keydown", (event) => {
  const from = openTabs.findIndex((open) => open.choose === document.activeElement);
  if (from === -1) {
    return;
  }
  if (event.key === "Delete") {
    event.preventDefault();
    void closeTab(openTabs[from]!);
    return;
  }
  const last = openTabs.length - 1;
  const to =
    event.key === "ArrowRight"
      ? (from + 1) % openTabs.length
      : event.key === "ArrowLeft"
        ? (from + last) % openTabs.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? last
            : null;
  if (to !== null) {
    event.preventDefault();
    const next = openTabs[to]!;
    chooseTab(next);
    next.choose.focus();
  }
});

/**
 * The tab a shortcut of the tabs goes to, or null when `event` is none of them. As in a browser: Ctrl+Tab and Ctrl+Shift+Tab go to
 * the next and the previous tab, around the ends, on a Mac too; Ctrl+1 to Ctrl+8 to the tab at that place, if there is one, and
 * Ctrl+9 to the last, with Cmd on a Mac; and Ctrl+W, Cmd+W on a Mac, closes the tab in view, which `"close"` stands for.
 */
function tabShortcut(event: KeyboardEvent): OpenTab | "close" | null {
  if (active === null || event.altKey) {
    return null;
  }
  // By the key's place too: WebKitGTK names Shift+Tab, which GTK turns into ISO_Left_Tab, "Unidentified", with the code "Tab".
  if ((event.key === "Tab" || event.code === "Tab") && event.ctrlKey && !event.metaKey) {
    const from = openTabs.indexOf(active);
    return openTabs[(from + (event.shiftKey ? openTabs.length - 1 : 1)) % openTabs.length] ?? null;
  }
  // The other key of shortcuts, Ctrl or Cmd, stays out of them, as does Shift.
  if (!hasShortcutKey(event) || event.shiftKey || (isMac() ? event.ctrlKey : event.metaKey)) {
    return null;
  }
  // By the letter, so that Ctrl+Z on AZERTY, whose Z sits where W does on QWERTY, stays undo; by the key's place on layouts
  // whose letters are not Latin, as browsers do.
  if (event.key.toLowerCase() === "w" || (!/^[a-z]$/i.test(event.key) && event.code === "KeyW")) {
    return "close";
  }
  // By the key's place, so that the shortcuts work on layouts where the digits take Shift.
  const place = /^Digit([1-9])$/.exec(event.code)?.[1];
  if (place === undefined) {
    return null;
  }
  return place === "9" ? openTabs[openTabs.length - 1]! : (openTabs[Number(place) - 1] ?? null);
}

// The shortcuts of the tabs work wherever the focus is, so the window takes them before the views do; a modal dialog, as the
// question on closing a tab or a form, holds them while it is open, and they do nothing while a view of gikli, as Settings, shows,
// as no tab is in view then. A held Ctrl+W closes one tab, not one for each repeat.
window.addEventListener(
  "keydown",
  (event) => {
    const shortcut = tabShortcut(event);
    if (shortcut === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (isModalOpen() || windowView !== null) {
      return;
    }
    if (shortcut === "close") {
      if (!event.repeat && active !== null) {
        void closeTab(active);
      }
      return;
    }
    if (shortcut !== active) {
      const inStrip = tabStrip.contains(document.activeElement);
      chooseTab(shortcut);
      if (inStrip) {
        shortcut.choose.focus();
      }
    }
  },
  true,
);

/**
 * How many reads of the operation log a window keeps and, apart from them, how many of the other commands, as many as the core keeps:
 * limits of the whole log, which the filter only hides.
 */
const KEPT_LOG_ENTRIES = 1000;

/** Every entry of the operation log this window holds, with which of them show while a Project is chosen. */
const logEntries = createLogEntries(KEPT_LOG_ENTRIES, belongsToProject);

/** The folder of the Project the operation log is narrowed to, or null while it shows every entry. Each window keeps its own. */
let logFilterFolder: string | null = null;

/** The Projects the filter offers now: those open in a tab, in the order of the tabs. */
let logFilterOptions: ProjectOption[] = [];

/** How the filter last narrowed the log, so that it is drawn again only when what it shows may differ. */
let appliedLogFilter = "";

/** Whether the list shows entries, and not the text that says there is none. */
function showsLogEntries(): boolean {
  return operationLogList.firstElementChild !== null;
}

/** Whether the list is scrolled to its end, or near it. */
function logAtEnd(): boolean {
  return operationLogEntries.scrollTop + operationLogEntries.clientHeight >= operationLogEntries.scrollHeight - 4;
}

/** Draws the entries that show, or says there is none, and scrolls to the end, or leaves the list where it is with `"keep"`. */
function showLog(scroll: "end" | "keep"): void {
  const top = operationLogEntries.scrollTop;
  const shown = logEntries.visible();
  if (shown.length === 0) {
    showLogEmpty();
    return;
  }
  operationLogStatus.replaceChildren();
  operationLogList.replaceChildren(...shown.map(logEntryView));
  operationLogEntries.scrollTop = scroll === "end" ? operationLogEntries.scrollHeight : top;
}

/** Adds a new entry at the end of the operation log view, unless the log already has it or the filter hides it. */
function appendLogEntry(entry: OperationLogEntry): void {
  const atEnd = logAtEnd();
  const appended = logEntries.append(entry);
  if (!appended.added) {
    return;
  }
  // The limits are of the whole log: the oldest entry of its kind went, and if the list showed it, it goes from there too.
  if (appended.dropped !== null) {
    operationLogList.children[appended.dropped]?.remove();
  }
  if (appended.shown) {
    operationLogStatus.replaceChildren();
    operationLogList.append(logEntryView(entry));
    // Follows new commands, unless the user scrolled up to read older ones.
    if (atEnd) {
      operationLogEntries.scrollTop = operationLogEntries.scrollHeight;
    }
  } else if (appended.dropped !== null && logEntries.visible().length === 0) {
    showLogEmpty();
  }
}

/** Puts `entries`, read from the core, before the entries that arrived as events meanwhile. */
function mergeLogEntries(entries: OperationLogEntry[]): void {
  if (logEntries.merge(entries) || !showsLogEntries()) {
    showLog("end");
  }
}

/** Drops every entry whose id is below `before`, as the user cleared the log, whatever the filter shows. */
function clearLogEntries(before: number): void {
  if (logEntries.clear(before) || !showsLogEntries()) {
    showLog("end");
  }
}

/** What the filter narrows the log by: the Project open in a tab at `folder`, with its Repositories as they are now. */
function logFilterProject(folder: string | null): FilterProject | null {
  const tab = folder === null ? undefined : projectTabs().find((each) => each.folder === folder);
  return tab === undefined ? null : { folder: tab.folder, roots: tab.repositoryRoots };
}

/**
 * Offers in the filter of the operation log each Project open in a tab, in the order of the tabs, after All Projects, and shows
 * the log as the choice narrows it. Called whenever a tab opens, closes or becomes a Project, and whenever the Repositories of a
 * Project change. The tab of a clone that has not ended, or that failed, is no Project yet and is not offered; when the tab of the
 * chosen Project closes, the choice goes back to All Projects.
 */
function showLogFilter(): void {
  logFilterOptions = projectOptions([...new Set(projectTabs().map((tab) => tab.folder))]);
  if (logFilterFolder !== null && !logFilterOptions.some(({ folder }) => folder === logFilterFolder)) {
    logFilterFolder = null;
  }
  const offered = JSON.stringify(logFilterOptions);
  if (logFilterSelect.dataset.offered !== offered) {
    logFilterSelect.dataset.offered = offered;
    logFilterSelect.offer([{ value: "", label: t("allProjects") }, ...logFilterOptions.map(({ folder, label }) => ({ value: folder, label, path: label === folder }))]);
  }
  logFilterSelect.value = logFilterFolder ?? "";
  applyLogFilter(false);
}

/**
 * Narrows the log to the Project chosen, or shows every entry. `scrollToEnd`, when the user changed the choice, scrolls the list to
 * its end as opening the Operation Log does; a change of the Repositories of the Project keeps the list where it is.
 */
function applyLogFilter(scrollToEnd: boolean): void {
  const project = logFilterProject(logFilterFolder);
  logEntries.filterBy(project);
  const filtering = project !== null;
  logFilterField.classList.toggle("filtering", filtering);
  showClearLabel(filtering);
  const applied = JSON.stringify(project);
  if (applied === appliedLogFilter && !scrollToEnd) {
    return;
  }
  appliedLogFilter = applied;
  showLog(scrollToEnd || logAtEnd() ? "end" : "keep");
}

logFilterSelect.addEventListener("change", () => {
  logFilterFolder = logFilterSelect.value === "" ? null : logFilterSelect.value;
  applyLogFilter(true);
});

/** Names Clear: Clear, or Clear All while a Project is chosen. Its icon is the same, so nothing in the header moves. */
function showClearLabel(all: boolean): void {
  renameAction(clearOperationLogButton, t(all ? "clearAllOperationLog" : "clearOperationLog"));
}

/** Says in the list that there is no entry: of the whole log, or of the Project chosen, naming it. */
function showLogEmpty(): void {
  const chosen = logFilterOptions.find(({ folder }) => folder === logFilterFolder);
  operationLogList.replaceChildren();
  operationLogStatus.replaceChildren(emptyState(operationLogEmpty(chosen ?? null), "full", "operation-log-empty"));
}

function logEntryView(entry: OperationLogEntry): HTMLElement {
  const view = document.createElement("div");
  view.className = "log-entry";
  view.dataset.testid = "log-entry";
  const failed = !entry.cancelled && (entry.error !== null || entry.exitCode !== 0);
  view.classList.toggle("failed", failed);
  // The folder on a line of its own, so the command starts at the left edge however long the folder's path is.
  const folder = document.createElement("p");
  folder.className = "log-folder";
  folder.textContent = entry.folder;
  folder.title = entry.folder;
  const command = document.createElement("pre");
  command.className = "log-command";
  command.textContent = t("operationLogCommand", { args: entry.args.join(" ") });
  view.append(folder, command);
  const output = entry.stdout + entry.stderr;
  if (output !== "") {
    const text = document.createElement("pre");
    text.className = "log-output";
    text.textContent = output;
    view.append(text);
  }
  if (failed) {
    const result = document.createElement("pre");
    result.className = "log-result";
    result.textContent =
      entry.error !== null
        ? t("operationLogNotStarted", { error: entry.error })
        : entry.exitCode === null
          ? t("operationLogEndedBySignal")
          : t("operationLogExitCode", { code: String(entry.exitCode) });
    view.append(result);
  }
  if (entry.cancelled) {
    const result = document.createElement("pre");
    result.className = "log-result";
    result.textContent = t("operationLogCancelled");
    view.append(result);
  }
  return view;
}

/** Wraps long lines of the operation log to its width, or lets them scroll sideways. */
function showSoftWrap(softWrap: boolean): void {
  showSoftWrapPressed(softWrap);
  operationLogEntries.classList.toggle("soft-wrap", softWrap);
}

/**
 * The prompts this window shows, by id, each in a modal dialog of its own over whatever shows, a dialog whose action waits on it
 * included. A dialog stays in place while others come and go, so what the user is typing survives.
 */
const shownPrompts = new Map<number, { prompt: Prompt; modal: ReturnType<typeof createModalDialog>; title: HTMLElement }>();

/** The prompts closed since this window started listening, so a late read does not bring them back. */
const closedPrompts = new Set<number>();

function showPrompt(prompt: Prompt): void {
  if (closedPrompts.has(prompt.id) || shownPrompts.has(prompt.id)) {
    return;
  }
  const { modal, focus, title } = promptDialog(prompt);
  shownPrompts.set(prompt.id, { prompt, modal, title });
  document.body.append(modal.dialog);
  modal.open(focus);
}

function closePrompt(id: number): void {
  closedPrompts.add(id);
  const shown = shownPrompts.get(id);
  shownPrompts.delete(id);
  shown?.modal.close();
  shown?.modal.dialog.remove();
}

/**
 * Names in `title` the Project `prompt` comes from, as the open tabs show it, or the folder of a clone. A Project whose tab opens
 * or closes while the prompt shows, as after the window loaded again, changes it: each change of the tabs names them again.
 */
function namePrompt(prompt: Prompt, title: HTMLElement): void {
  // The tab in view, unless it is being taken out of the window.
  const inView = active !== null && openTabs.includes(active) ? projectOf(active) : null;
  const name = nameOfFolder(promptFolder(prompt.source, inView, projectTabs()));
  title.textContent = t(PROMPT_TITLES[prompt.kind], { name });
}

/** Names again the Project of each prompt shown, as a Project tab opened or closed. */
function renamePrompts(): void {
  shownPrompts.forEach(({ prompt, title }) => namePrompt(prompt, title));
}

const PROMPT_TITLES: Record<PromptKind, StringKey> = {
  username: "promptUsername",
  password: "promptPassword",
  passphrase: "promptPassphrase",
  hostKey: "promptHostKey",
  other: "promptOther",
};

/**
 * A prompt in a modal dialog, with what it takes to answer it, and where the dialog starts. The answer goes to the core and stays
 * nowhere here. Escape does what Cancel does, or Do Not Connect for a host key; the dialog closes once the core says the prompt
 * is closed.
 */
function promptDialog(prompt: Prompt): { modal: ReturnType<typeof createModalDialog>; focus: HTMLElement; title: HTMLElement } {
  const asksText = prompt.kind !== "hostKey";
  const view = document.createElement(asksText ? "form" : "div");
  view.classList.add("modal-form");
  view.dataset.testid = "prompt";
  view.dataset.kind = prompt.kind;
  const title = document.createElement("h2");
  title.dataset.testid = "prompt-title";
  namePrompt(prompt, title);
  const question = document.createElement("p");
  question.className = "prompt-text";
  question.dataset.testid = "prompt-text";
  question.textContent = prompt.text;
  let answered = false;
  const respond = async (response: () => Promise<void>): Promise<void> => {
    if (answered) {
      return;
    }
    answered = true;
    view.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input").forEach((control) => {
      control.disabled = true;
    });
    try {
      await response();
    } catch (error) {
      closePrompt(prompt.id);
      report(error);
    }
  };
  const button = (testId: string, text: StringKey, response: () => Promise<void>): HTMLButtonElement => {
    const made = document.createElement("button");
    made.type = "button";
    made.dataset.testid = testId;
    made.textContent = t(text);
    made.addEventListener("click", () => void respond(response));
    return made;
  };
  if (!asksText) {
    // Not trusting comes first, so it has the focus: a stray Enter must not trust a key.
    const reject = button("prompt-reject", "promptRejectHostKey", () => answerPrompt(prompt.id, "no"));
    const accept = button("prompt-accept", "promptAcceptHostKey", () => answerPrompt(prompt.id, "yes"));
    view.append(title, question, modalActions(reject, accept));
    const modal = createModalDialog("prompt-dialog", view, { title, description: question, dismiss: () => void respond(() => answerPrompt(prompt.id, "no")) });
    return { modal, focus: reject, title };
  }
  const input = document.createElement("input");
  input.type = prompt.kind === "username" ? "text" : "password";
  input.dataset.testid = "prompt-answer";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", prompt.text);
  view.addEventListener("submit", (event) => {
    event.preventDefault();
    void respond(() => answerPrompt(prompt.id, input.value));
  });
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.dataset.testid = "prompt-submit";
  submit.className = "button-primary";
  submit.textContent = t("promptAnswer");
  const cancel = button("prompt-cancel", "promptCancel", () => cancelPrompt(prompt.id));
  const notKept = document.createElement("p");
  notKept.className = "hint";
  notKept.id = `prompt-hint-${prompt.id}`;
  notKept.textContent = t("promptNotKept");
  // Read out with the field, as the focus starts there.
  input.setAttribute("aria-describedby", notKept.id);
  // The hint sits under the field, as a field's parts do.
  const field = document.createElement("div");
  field.className = "modal-field";
  field.append(input, notKept);
  view.append(title, question, field, modalActions(cancel, submit));
  const modal = createModalDialog("prompt-dialog", view, { title, description: question, dismiss: () => void respond(() => cancelPrompt(prompt.id)) });
  return { modal, focus: cancel, title };
}

/** The message area under the header of each view of gikli. */
const WINDOW_VIEW_MESSAGES: Record<WindowView, HTMLElement> = {
  "operation-log": operationLogMessages,
  settings: settingsMessages,
};

/**
 * Reports an error of an action of the view of gikli `view`: under its header, until the next action there succeeds, while it
 * still shows; once the user left it, as the action ended, where any other error goes.
 */
function reportIn(view: WindowView, error: unknown): void {
  if (windowView === view) {
    WINDOW_VIEW_MESSAGES[view].replaceChildren(errorView(error));
  } else {
    report(error);
  }
}

/**
 * Reports an error from the core: on the welcome screen, or in a notice over the views of the tab in view, where it takes the place
 * of the last error of the same `action`, or, with none named, of the same words. `retry`, if given, runs once the user has done
 * what an explained failure offers; `offer`, if given, comes under the error.
 */
function report(error: unknown, action = describeError(error), retry?: () => void, offer?: FailureOffer): void {
  if (active === null) {
    welcomeMessages.replaceChildren(errorView(error, retry, offer));
    startScreen.say([error, action, retry, offer]);
  } else {
    if (active.tab.kind === "project") {
      active.tab.report(error, action, retry, offer);
    } else {
      active.tab.report(error, retry, offer);
    }
  }
}

/** Takes away why `action` last failed, in the tab in view, as the user tries it again. */
function clearReport(action: string): void {
  projectOf(active)?.clearReport(action);
}
