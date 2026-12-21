// The tab of a clone, from the moment the clone starts until it ends. The window opens it at once, named after the folder the
// clone goes into, so the user follows the clone there, cancels it there, and works in other tabs meanwhile. It says which folder
// the clone goes into and, once git runs, from which URL, then shows the clone's progress and Cancel while it runs, or why it
// failed or that it was cancelled, with ways to close it or to edit the clone and try again. When the clone ends, the window makes
// the tab the cloned Project.

import { isFailure, type LongOperation, type RunningOperation } from "./core";
import { copyTemplates, folderName, showPaths } from "./dom";
import { errorView, type FailureOffer } from "./failures";
import type { ProjectView } from "./navigation-bar";
import { describeOperation, type RunningOperations } from "./operations-view";
import type { PathText } from "./path-wrap";
import { t } from "./strings";

export interface CloneTab {
  /** What the tab shows: a clone on its way to becoming a Project. */
  readonly kind: "clone";
  /** The folder the clone goes into, as the core resolved it from the one the user gave: the folder its long operation names. */
  readonly folder: string;
  /** The URL as the user gave it to the clone, credentials included: what its Edit and Try Again fills the form with. */
  readonly url: string;
  /** Its view, which goes in the body of the window. */
  readonly body: HTMLElement;
  /** What goes at the foot of the window for it: nothing, as long as it shows a clone. */
  readonly foot: HTMLElement;
  /** The id of its clone's long operation, once it started and the window gave it here, or null until then. */
  readonly operation: number | null;
  /** Takes the long operation `id`, its clone's, which shows in its view from now on. */
  claim(id: number): void;
  /**
   * Resolves once there is something to ask about before its tab closes, or nothing any more: once its clone's long operation
   * is here, or its clone failed, or the tab let go of it.
   */
  readonly started: Promise<void>;
  /** Its clone's long operation while it runs, or undefined before it started and once it ended. */
  readonly running: RunningOperation | undefined;
  /** Whether its clone failed or was cancelled, which its view shows until the tab closes. */
  readonly failed: boolean;
  /** Shows that its clone failed with `error`, or was cancelled. With `focus`, its Edit and Try Again button takes the focus. */
  fail(error: unknown, focus: boolean): void;
  /** Shows its view, or with null hides it while one of the window's, as Settings, takes its place. */
  showView(view: ProjectView | null): void;
  /** What its clone does, in the words of the question on closing its tab. */
  describeOperation(operation: LongOperation): PathText;
  /**
   * Shows an error of the window above its title, apart from its clone, as the welcome screen does. `retry`, if given, runs once
   * the user has done what an explained failure offers; `offer`, if given, comes under the error.
   */
  report(error: unknown, retry?: () => void, offer?: FailureOffer): void;
  /** Lets go of what it holds, as its tab closes or becomes the cloned Project. */
  close(): void;
}

/** What the tab of a clone needs from the window. */
export interface CloneTabStart {
  /** The long operations running, among which its clone's shows in its view. */
  operations: RunningOperations;
  /** Puts its view in the page, where the views of the window's body go, and its foot where those at its foot go. */
  place(body: HTMLElement, foot: HTMLElement): void;
  /** The user asked from its view to close its tab, once its clone failed. */
  close(): void;
  /** The user asked from its view to edit its clone and try again, once it failed or was cancelled: the window opens the clone form. */
  edit(): void;
}

/** How many tabs of clones were created in this page, so the ids of each are its own. */
let created = 0;

/** Creates the tab of a clone of `url`, as the user gave it, into `folder`, which has just started. */
export function createCloneTab(url: string, folder: string, start: CloneTabStart): CloneTab {
  created += 1;
  const {
    copies: [copy],
    element,
  } = copyTemplates(`clone-tab-${created}-`, "clone-tab-body");
  const body = copy!.firstElementChild as HTMLElement;
  const foot = document.createElement("div");
  foot.className = "project-tab-part";
  start.place(body, foot);
  const name = folderName(folder);
  const view = element<HTMLElement>("clone-tab");
  const messages = element<HTMLElement>("clone-tab-messages");
  const title = element<HTMLElement>("clone-tab-title");
  const urlLabel = element<HTMLElement>("clone-tab-url-label");
  const urlValue = element<HTMLElement>("clone-tab-url");
  const result = element<HTMLElement>("clone-result");
  const actions = element<HTMLElement>("clone-tab-actions");
  const closeButton = element<HTMLButtonElement>("clone-tab-close");
  const editButton = element<HTMLButtonElement>("clone-tab-edit");
  title.textContent = t("cloneTabTitle", { name });
  urlLabel.textContent = t("cloneUrlLabel");
  element<HTMLElement>("clone-tab-folder-label").textContent = t("cloneFolderLabel");
  showPaths(element<HTMLElement>("clone-tab-folder"), folder);
  closeButton.textContent = t("cloneTabClose");
  closeButton.addEventListener("click", start.close);
  editButton.textContent = t("cloneTabEdit");
  editButton.addEventListener("click", start.edit);
  // The URL shows as the core gives it with the clone's operation, with any password in it hidden.
  urlLabel.hidden = urlValue.hidden = true;

  /** The id of its clone's long operation, once it started. */
  let operation: number | null = null;
  let failed = false;
  let markStarted = (): void => {};
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });

  const stopShowing = start.operations.showIn(
    element<HTMLElement>("clone-tab-operations"),
    element<HTMLElement>("clone-tab-operations-announcer"),
    ({ id }) => id === operation,
    () => ({ text: t("cloneTabOperation"), paths: [] }),
  );

  return {
    kind: "clone",
    folder,
    url,
    body,
    foot,
    get operation() {
      return operation;
    },
    claim(id) {
      operation = id;
      const running = start.operations.get(id)?.operation;
      if (running?.kind === "clone") {
        showPaths(urlValue, running.url);
        urlLabel.hidden = urlValue.hidden = false;
      }
      markStarted();
    },
    started,
    get running() {
      return operation === null ? undefined : start.operations.get(operation);
    },
    get failed() {
      return failed;
    },
    fail(error, focus) {
      failed = true;
      // A plain cancel says so in the title, and has nothing more to explain.
      const cancelled = isFailure(error) && error.kind === "operationCancelled";
      title.textContent = t(cancelled ? "cloneTabCancelledTitle" : "cloneTabFailedTitle", { name });
      const explained = !(cancelled && error.leftBehind === null);
      result.replaceChildren(...(explained ? [errorView(error)] : []));
      result.hidden = !explained;
      actions.hidden = false;
      if (focus) {
        editButton.focus();
      }
      markStarted();
    },
    showView(shown) {
      view.hidden = shown === null;
    },
    describeOperation: (running) => describeOperation(running, null),
    report(error, retry, offer) {
      messages.replaceChildren(errorView(error, retry, offer));
    },
    close() {
      stopShowing();
      markStarted();
    },
  };
}
