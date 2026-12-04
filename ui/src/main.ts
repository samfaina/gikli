// The window: its Navigation bar, the strip above its views with the + that opens a Project, the clone form, the Settings and
// Operation Log views, the prompts, and the Project it shows, in a Project tab of its own. The events from the core come here,
// and each goes to what it is about.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";

import {
  addRepository,
  answerPrompt,
  cancelPrompt,
  checkGit,
  clearOperationLog,
  cloneRepository,
  cloneUrlForms,
  createRepository,
  formatVersion,
  isFailure,
  notifications,
  onCoreEvent,
  openProject,
  operationLog,
  pendingPrompts,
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
  startupFolder,
  testGit,
  windowForProject,
  type CloneUrlForms,
  type CoreEvent,
  type GitCheck,
  type Notification,
  type OperationLogEntry,
  type Project,
  type Prompt,
  type PromptKind,
} from "./core";
import { element, folderName, line } from "./dom";
import { iconButton, labelWithIcon } from "./icons";
import { createNavigationBar, type View } from "./navigation-bar";
import { installTooltips } from "./tooltip";
import { describeError, errorView } from "./failures";
import { createOperationsView } from "./operations-view";
import { createProjectTab, type ProjectTab } from "./project-tab";
import { t, type StringKey } from "./strings";

const openButton = element<HTMLButtonElement>("open-folder");
const newRepositoryButton = element<HTMLButtonElement>("new-repository");
const cloneButton = element<HTMLButtonElement>("toggle-clone");
const cancelCloneButton = element<HTMLButtonElement>("cancel-clone");
const addProjectButton = element<HTMLButtonElement>("add-project");
const addProjectMenu = element<HTMLElement>("add-project-menu");
const projectName = element<HTMLElement>("project-name");
const cloneView = element<HTMLElement>("clone-view");
const clonePanel = element<HTMLFormElement>("clone");
const cloneUrlInput = element<HTMLInputElement>("clone-url");
const cloneUrlHttpsInput = element<HTMLInputElement>("clone-url-https");
const cloneUrlSshInput = element<HTMLInputElement>("clone-url-ssh");
const cloneFolderInput = element<HTMLInputElement>("clone-folder");
const browseCloneFolderButton = element<HTMLButtonElement>("browse-clone-folder");
const startCloneButton = element<HTMLButtonElement>("start-clone");
const cloneResult = element<HTMLElement>("clone-result");
const gitStatus = element<HTMLElement>("git-status");
const gitWarning = element<HTMLElement>("git-warning");
const welcomeView = element<HTMLElement>("welcome");
const settingsPanel = element<HTMLElement>("settings");
const gitPathInput = element<HTMLInputElement>("git-path");
const testGitButton = element<HTMLButtonElement>("test-git");
const saveGitPathButton = element<HTMLButtonElement>("save-git-path");
const gitTestResult = element<HTMLElement>("git-test-result");
const operationLogPanel = element<HTMLElement>("operation-log");
const operationLogEntries = element<HTMLElement>("operation-log-entries");
const softWrapInput = element<HTMLInputElement>("operation-log-soft-wrap");
const clearOperationLogButton = element<HTMLButtonElement>("clear-operation-log");
const promptsView = element<HTMLElement>("prompts");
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
showMessage(t("noProject"));
element<HTMLElement>("settings-title").textContent = t("settings");
element<HTMLElement>("git-path-label").textContent = t("gitPathLabel");
element<HTMLElement>("git-path-hint").textContent = t("gitPathHint");
gitPathInput.placeholder = t("gitPathPlaceholder");
testGitButton.textContent = t("testGit");
saveGitPathButton.textContent = t("saveGitPath");
element<HTMLElement>("operation-log-title").textContent = t("operationLog");
element<HTMLElement>("operation-log-soft-wrap-label").textContent = t("softWrap");
clearOperationLogButton.textContent = t("clearOperationLog");
promptsView.setAttribute("aria-label", t("promptsTitle"));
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

/** The views of the Project this window shows, once it shows one. */
let tab: ProjectTab | null = null;

/** Where the long operations show while the window shows no Project: the tab that opens takes them over, and its place. */
const welcomeOperationsView = element<HTMLElement>("operations");
const welcomeOperations = createOperationsView(welcomeOperationsView, report);

/** The notifications raised about Projects this window shows no tab of, by id: a tab that opens takes the ones about its Project. */
const waitingNotifications = new Map<number, Notification>();

/** The notifications removed since this window started listening, so a late read does not bring them back. */
const removedNotifications = new Set<number>();

const navigationBar = createNavigationBar((view) => void showView(view));

/** The window's own view in place of the Project's, or null while the Project's views, or the start message, show. */
let windowView: "operation-log" | "settings" | "clone" | null = null;

/** Tells the latest view the user asked for from one an earlier request was still loading. */
let viewRequest = 0;

/**
 * Shows `view`: one of the Project's, or the Operation Log, Settings or the clone form, which take the place of the Project's
 * views. Settings show once they are read, so what they show is what is saved.
 */
async function showView(view: View | "clone"): Promise<void> {
  const request = ++viewRequest;
  if (view === "settings" && windowView !== "settings") {
    try {
      await loadSettings();
    } catch (error) {
      report(error);
    }
    if (request !== viewRequest) {
      return;
    }
  }
  windowView = view === "operation-log" || view === "settings" || view === "clone" ? view : null;
  settingsPanel.hidden = windowView !== "settings";
  cloneView.hidden = windowView !== "clone";
  // Settings say what is wrong with git themselves.
  gitWarning.hidden = windowView === "settings" || !gitStatus.classList.contains("warning");
  operationLogPanel.hidden = windowView !== "operation-log";
  welcomeView.hidden = windowView !== null;
  if (windowView === "operation-log") {
    operationLogEntries.scrollTop = operationLogEntries.scrollHeight;
  }
  tab?.showView(windowView === null ? (view as ProjectTab["view"]) : null);
  markView();
}

/** Marks in the Navigation bar the view in view. */
function markView(): void {
  // The clone form has no item of its own in the bar.
  navigationBar.mark(windowView === "clone" ? null : (windowView ?? tab?.view ?? null));
}

// What the user edited in a diff is saved when the window closes. When it cannot be, the window
// stays, with the reason on screen, which the diff in Changes shows.
void getCurrentWindow().onCloseRequested(async (event) => {
  if (tab !== null && !(await tab.saveEdits())) {
    event.preventDefault();
    void showView("changes");
  }
});

saveOnChange(useCredentialHelperInput, async (checked) => (await setUseCredentialHelper(checked)).useCredentialHelper);
saveOnChange(cloneSubmodulesInput, async (checked) => (await setCloneSubmodulesRecursively(checked)).cloneSubmodulesRecursively);
saveOnChange(diffLocalSideEditableInput, async (checked) => {
  const saved = await setDiffLocalSideEditable(checked);
  tab?.refreshDiff();
  return saved.diffLocalSideEditable;
});
saveOnChange(goToNextFileInput, async (checked) => {
  const saved = await setGoToNextFileAfterLastChange(checked);
  tab?.refreshDiff();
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
  tab?.refreshChanges();
  return saved.stagingMode;
});

softWrapInput.addEventListener("change", async () => {
  softWrapInput.disabled = true;
  try {
    const saved = await setOperationLogSoftWrap(softWrapInput.checked);
    showSoftWrap(saved.operationLogSoftWrap);
  } catch (error) {
    softWrapInput.checked = !softWrapInput.checked;
    report(error);
  } finally {
    softWrapInput.disabled = false;
  }
});

clearOperationLogButton.addEventListener("click", () => void clearOperationLog());

/** Shows in the Settings view the settings as they are saved now. */
async function loadSettings(): Promise<void> {
  const current = await settings();
  gitPathInput.value = current.gitPath ?? "";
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
  gitTestResult.textContent = "";
}

testGitButton.addEventListener("click", async () => {
  const path = gitPathInput.value.trim();
  if (path === "") {
    gitTestResult.textContent = t("gitPathEmpty");
    return;
  }
  testGitButton.disabled = true;
  gitTestResult.textContent = t("testingGit");
  try {
    gitTestResult.textContent = describeGit(await testGit(path));
  } finally {
    testGitButton.disabled = false;
  }
});

saveGitPathButton.addEventListener("click", async () => {
  const path = gitPathInput.value.trim();
  saveGitPathButton.disabled = true;
  try {
    const git = await setGitPath(path === "" ? null : path);
    showGit(git);
    gitTestResult.textContent = t("gitPathSaved", { result: describeGit(git) });
  } catch (error) {
    gitTestResult.textContent = describeError(error);
  } finally {
    saveGitPathButton.disabled = false;
  }
});

openButton.addEventListener("click", async () => {
  const folder = await open({ directory: true, title: t("openFolderDialogTitle") });
  if (typeof folder === "string") {
    await openFolder(folder);
  }
});

// In a window that shows a Project, a new Repository inside it joins it; any other opens as a Project.
newRepositoryButton.addEventListener("click", async () => {
  const folder = await open({ directory: true, title: t("newRepositoryDialogTitle") });
  if (typeof folder !== "string") {
    return;
  }
  newRepositoryButton.disabled = true;
  try {
    const repository = await createRepository(folder);
    if (tab === null) {
      await openFolder(repository.root);
      return;
    }
    try {
      tab.show(await addRepository(tab.folder, repository));
    } catch (error) {
      if (!isFailure(error) || error.kind !== "repositoryOutsideProject") {
        throw error;
      }
      await openFolder(repository.root);
    }
  } catch (error) {
    report(error);
  } finally {
    newRepositoryButton.disabled = false;
  }
});

cloneButton.addEventListener("click", async () => {
  await showView("clone");
  cloneUrlInput.focus();
});

cancelCloneButton.addEventListener("click", async () => {
  await closeClone();
  addProjectButton.focus();
});

/** Leaves the clone form for the view it took the place of. */
async function closeClone(): Promise<void> {
  if (windowView === "clone") {
    await showView(tab?.view ?? "changes");
  }
}

// The + offers Open Folder…, Clone… and New Repository… in a menu under it, which the arrow keys go through.
addProjectButton.addEventListener("click", () => {
  if (addProjectMenu.hidden) {
    openAddProjectMenu();
  } else {
    closeAddProjectMenu();
  }
});
// So that clicking an item does not take the focus from it, which would close the menu first.
addProjectMenu.addEventListener("mousedown", (event) => event.preventDefault());
addProjectMenu.addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest("button") !== null) {
    closeAddProjectMenu();
  }
});
addProjectMenu.addEventListener("focusout", (event) => {
  if (!(event.relatedTarget instanceof Node && (addProjectMenu.contains(event.relatedTarget) || event.relatedTarget === addProjectButton))) {
    closeAddProjectMenu();
  }
});
addProjectMenu.addEventListener("keydown", (event) => {
  const items = [...addProjectMenu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  const from = items.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === "Escape") {
    closeAddProjectMenu();
    addProjectButton.focus();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    // From the menu itself, ArrowDown goes to the first item and ArrowUp to the last.
    const to = from === -1 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (from + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
    items[to]?.focus();
  }
});

/** Opens the menu of the + under it, with the focus on its first item. */
function openAddProjectMenu(): void {
  addProjectMenu.hidden = false;
  addProjectButton.setAttribute("aria-expanded", "true");
  const under = addProjectButton.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(addProjectMenu).getPropertyValue("--space-2"));
  addProjectMenu.style.left = `${Math.min(under.left, window.innerWidth - addProjectMenu.offsetWidth)}px`;
  addProjectMenu.style.top = `${under.bottom + gap}px`;
  addProjectMenu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
}

/** Closes the menu of the +. */
function closeAddProjectMenu(): void {
  addProjectMenu.hidden = true;
  addProjectButton.setAttribute("aria-expanded", "false");
}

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

clonePanel.addEventListener("submit", async (event) => {
  event.preventDefault();
  cloning = true;
  updateStartClone();
  cloneResult.replaceChildren();
  try {
    const project = await cloneRepository(cloneUrlInput.value.trim(), cloneFolderInput.value.trim());
    clonePanel.reset();
    await closeClone();
    await updateCloneUrlChoice();
    await showInItsWindow(project);
  } catch (error) {
    cloneResult.replaceChildren(errorView(error));
  } finally {
    cloning = false;
    updateStartClone();
  }
});

void start();

/** Saves a setting when the user changes `input`, with what `save` says was saved. When it fails, `input` goes back. */
function saveOnChange(input: HTMLInputElement, save: (checked: boolean) => Promise<boolean>, saved?: (checked: boolean) => void): void {
  input.addEventListener("change", async () => {
    input.disabled = true;
    try {
      input.checked = await save(input.checked);
    } catch (error) {
      input.checked = !input.checked;
      report(error);
    } finally {
      input.disabled = false;
      saved?.(input.checked);
    }
  });
}

/** Whether this window is cloning, which it does one at a time. */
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
    case "notificationRaised":
      if (tab?.folder === event.payload.project) {
        tab.handle(event);
      } else {
        waitingNotifications.set(event.payload.id, event.payload);
      }
      break;
    case "notificationChanged":
      if (tab?.folder === event.payload.project) {
        tab.handle(event);
      } else if (waitingNotifications.has(event.payload.id)) {
        waitingNotifications.set(event.payload.id, event.payload);
      }
      break;
    case "notificationRemoved":
      removedNotifications.add(event.payload.id);
      waitingNotifications.delete(event.payload.id);
      tab?.handle(event);
      break;
    // While a window shows one Project, every long operation shows in its one tab, a clone's too.
    case "operationStarted":
    case "operationProgress":
    case "operationHook":
    case "operationFinished":
      (tab ?? welcomeOperations).handle(event);
      break;
    case "filesChanged":
    case "conflictsLeft":
      tab?.handle(event);
      break;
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
  const [current, logged, raised, running, waiting] = await Promise.all([
    settings(),
    operationLog(),
    notifications(),
    runningOperations(),
    pendingPrompts(),
  ]);
  waiting.forEach(showPrompt);
  showSoftWrap(current.operationLogSoftWrap);
  mergeLogEntries(logged);
  // No tab is open yet: the notifications wait for the tab of their Project.
  for (const notification of raised) {
    if (!removedNotifications.has(notification.id) && !waitingNotifications.has(notification.id)) {
      waitingNotifications.set(notification.id, notification);
    }
  }
  welcomeOperations.merge(running);
  showGit(await checkGit());
  // Even without a usable git, a folder under \\wsl$ opens with the git of its distribution;
  // any other folder reports why it cannot open.
  addProjectButton.disabled = false;
  const folder = await startupFolder();
  if (folder !== null) {
    await openFolder(folder);
  }
}

/** Shows the git gikli uses. */
function showGit(git: GitCheck): void {
  gitStatus.classList.toggle("warning", git.status !== "ready");
  gitStatus.textContent = describeGit(git);
  // A git gikli cannot use is said over every view, not only in Settings.
  gitWarning.textContent = gitStatus.textContent;
  gitWarning.hidden = git.status === "ready" || windowView === "settings";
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

/** Opens `folder` as a Project, in this window or in a window of its own. */
async function openFolder(folder: string): Promise<void> {
  let project: Project;
  try {
    project = await openProject(folder);
  } catch (error) {
    report(error, () => void openFolder(folder));
    return;
  }
  await showInItsWindow(project);
}

/** Shows `project` in this window or in a window of its own. */
async function showInItsWindow(project: Project): Promise<void> {
  try {
    const shown = await windowForProject(project.folder);
    if (shown.kind === "here") {
      showProject(project);
    }
  } catch (error) {
    report(error);
  }
}

/**
 * Shows `project` in this window: in a new tab, which takes the notifications about it and the running operations, or in its tab
 * again when it has one.
 */
function showProject(project: Project): void {
  if (tab !== null) {
    tab.show(project);
    return;
  }
  const mine = [...waitingNotifications.values()].filter((notification) => notification.project === project.folder);
  for (const notification of mine) {
    waitingNotifications.delete(notification.id);
  }
  tab = createProjectTab(project, {
    notifications: mine,
    operations: welcomeOperations.handOver(),
    place: (body, foot) => {
      welcomeView.replaceWith(body);
      welcomeOperationsView.replaceWith(foot);
    },
    viewChanged: markView,
  });
  document.title = t("windowTitle", { name: folderName(project.folder) });
  projectName.textContent = folderName(project.folder);
  projectName.title = project.folder;
  projectName.hidden = false;
  navigationBar.showProjectViews(true);
  // The Project the user opened comes into view, even from Settings.
  void showView("changes");
}

/** How many operation log entries a window shows, as many as the core keeps. */
const SHOWN_LOG_ENTRIES = 1000;

/** The ids of the operation log entries this window shows, oldest first, matching the views in {@link operationLogEntries}. */
const shownLogIds: number[] = [];

/** Entries with a lower id were cleared: a late read of the log must not bring them back. */
let logClearedBefore = 0;

/** Adds a new entry at the end of the operation log view, unless the view already shows it. */
function appendLogEntry(entry: OperationLogEntry): void {
  const last = shownLogIds[shownLogIds.length - 1];
  if (entry.id < logClearedBefore || (last !== undefined && entry.id <= last)) {
    return;
  }
  const atEnd =
    operationLogEntries.scrollTop + operationLogEntries.clientHeight >= operationLogEntries.scrollHeight - 4;
  if (shownLogIds.length === 0) {
    operationLogEntries.replaceChildren();
  }
  shownLogIds.push(entry.id);
  operationLogEntries.append(logEntryView(entry));
  while (shownLogIds.length > SHOWN_LOG_ENTRIES) {
    shownLogIds.shift();
    operationLogEntries.firstElementChild?.remove();
  }
  // Follows new commands, unless the user scrolled up to read older ones.
  if (atEnd) {
    operationLogEntries.scrollTop = operationLogEntries.scrollHeight;
  }
}

/** Puts `entries`, read from the core, before the entries that arrived as events meanwhile. */
function mergeLogEntries(entries: OperationLogEntry[]): void {
  const first = shownLogIds[0];
  const older = entries.filter((entry) => entry.id >= logClearedBefore && (first === undefined || entry.id < first));
  const room = Math.max(0, SHOWN_LOG_ENTRIES - shownLogIds.length);
  const kept = older.slice(Math.max(0, older.length - room));
  if (kept.length > 0) {
    if (shownLogIds.length === 0) {
      operationLogEntries.replaceChildren();
    }
    shownLogIds.unshift(...kept.map((entry) => entry.id));
    operationLogEntries.prepend(...kept.map(logEntryView));
    operationLogEntries.scrollTop = operationLogEntries.scrollHeight;
  }
  if (shownLogIds.length === 0) {
    showLogEmpty();
  }
}

/** Drops every entry whose id is below `before`, as the user cleared the log. */
function clearLogEntries(before: number): void {
  logClearedBefore = Math.max(logClearedBefore, before);
  while (shownLogIds.length > 0 && shownLogIds[0]! < logClearedBefore) {
    shownLogIds.shift();
    operationLogEntries.firstElementChild?.remove();
  }
  if (shownLogIds.length === 0) {
    showLogEmpty();
  }
}

function showLogEmpty(): void {
  operationLogEntries.replaceChildren(line("operation-log-empty", t("operationLogEmpty")));
}

function logEntryView(entry: OperationLogEntry): HTMLElement {
  const view = document.createElement("div");
  view.className = "log-entry";
  view.dataset.testid = "log-entry";
  const failed = !entry.cancelled && (entry.error !== null || entry.exitCode !== 0);
  view.classList.toggle("failed", failed);
  const command = document.createElement("pre");
  command.className = "log-command";
  command.textContent = t("operationLogCommand", { folder: entry.folder, args: entry.args.join(" ") });
  view.append(command);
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
  softWrapInput.checked = softWrap;
  operationLogEntries.classList.toggle("soft-wrap", softWrap);
}

/** The prompts this window shows, by id. A view stays in place while others come and go, so what the user is typing survives. */
const shownPrompts = new Map<number, HTMLElement>();

/** The prompts closed since this window started listening, so a late read does not bring them back. */
const closedPrompts = new Set<number>();

function showPrompt(prompt: Prompt): void {
  if (closedPrompts.has(prompt.id) || shownPrompts.has(prompt.id)) {
    return;
  }
  const view = promptView(prompt);
  shownPrompts.set(prompt.id, view);
  promptsView.append(view);
  promptsView.hidden = false;
  view.querySelector<HTMLElement>("input, button")?.focus();
}

function closePrompt(id: number): void {
  closedPrompts.add(id);
  shownPrompts.get(id)?.remove();
  shownPrompts.delete(id);
  promptsView.hidden = shownPrompts.size === 0;
}

const PROMPT_TITLES: Record<PromptKind, StringKey> = {
  username: "promptUsername",
  password: "promptPassword",
  passphrase: "promptPassphrase",
  hostKey: "promptHostKey",
  other: "promptOther",
};

/** A prompt with what it takes to answer it. The answer goes to the core and stays nowhere here. */
function promptView(prompt: Prompt): HTMLElement {
  const view = document.createElement("form");
  view.className = "prompt";
  view.dataset.testid = "prompt";
  view.dataset.kind = prompt.kind;
  const title = document.createElement("h2");
  title.textContent = t(PROMPT_TITLES[prompt.kind]);
  const question = document.createElement("p");
  question.className = "prompt-text";
  question.dataset.testid = "prompt-text";
  question.textContent = prompt.text;
  const respond = async (response: () => Promise<void>): Promise<void> => {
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
  const actions = document.createElement("div");
  actions.className = "notification-actions";
  if (prompt.kind === "hostKey") {
    // Not trusting comes first, so it has the focus: a stray Enter must not trust a key.
    actions.append(
      button("prompt-reject", "promptRejectHostKey", () => answerPrompt(prompt.id, "no")),
      button("prompt-accept", "promptAcceptHostKey", () => answerPrompt(prompt.id, "yes")),
    );
    view.append(title, question, actions);
    return view;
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
  cancel.className = "button-ghost";
  actions.append(submit, cancel);
  const notKept = document.createElement("p");
  notKept.className = "hint";
  notKept.textContent = t("promptNotKept");
  view.append(title, question, input, notKept, actions);
  return view;
}

function showMessage(text: string): void {
  welcomeView.replaceChildren(line("message", text));
}

/**
 * Reports an error from the core: in place of the start message, or above the Project this window shows.
 * `retry`, if given, runs once the user has done what an explained failure offers.
 */
function report(error: unknown, retry?: () => void): void {
  if (tab === null) {
    welcomeView.replaceChildren(errorView(error, retry));
  } else {
    tab.report(error, retry);
  }
}
