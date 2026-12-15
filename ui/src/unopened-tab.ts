// The tab of a Project that did not open, as one gikli reopened at startup whose folder is gone, on a drive that is not there or in
// a WSL distribution that does not answer. It keeps the Project's place among the tabs, says which folder did not open and why, and
// offers Try Again. When the Project opens, the window makes the tab the Project's; closing it takes the Project out of the tabs.

import type { LongOperation } from "./core";
import { copyTemplates, folderName, showPaths } from "./dom";
import { errorView, type FailureOffer } from "./failures";
import type { ProjectView } from "./navigation-bar";
import { describeOperation } from "./operations-view";
import type { PathText } from "./path-wrap";
import { t } from "./strings";

export interface UnopenedTab {
  /** What the tab shows: a Project that did not open. */
  readonly kind: "unopened";
  /** The folder of the Project, as the tab names it. */
  readonly folder: string;
  /** Its view, which goes in the body of the window. */
  readonly body: HTMLElement;
  /** What goes at the foot of the window for it: nothing, as it shows no Project's views. */
  readonly foot: HTMLElement;
  /**
   * Shows why the Project did not open, with Try Again enabled again. `retry`, if given, runs once the user has done what an
   * explained failure offers.
   */
  fail(error: unknown, retry?: () => void): void;
  /** Shows its view, or with null hides it while one of the window's, as Settings, takes its place. */
  showView(view: ProjectView | null): void;
  /** What a long operation does, in the words of the question on closing its tab; none runs in a Project that did not open. */
  describeOperation(operation: LongOperation): PathText;
  /**
   * Shows an error of the window above its title, apart from the Project's opening, as the welcome screen does. `retry`, if given,
   * runs once the user has done what an explained failure offers; `offer`, if given, comes under the error.
   */
  report(error: unknown, retry?: () => void, offer?: FailureOffer): void;
  /** Lets go of what it holds, as its tab closes or becomes the Project's. */
  close(): void;
}

/** What the tab of a Project that did not open needs from the window. */
export interface UnopenedTabStart {
  /** Puts its view in the page, where the views of the window's body go, and its foot where those at its foot go. */
  place(body: HTMLElement, foot: HTMLElement): void;
  /** The user asked from its view to open its Project again, which the window does. */
  retry(): void;
}

/** How many tabs of Projects that did not open were created in this page, so the ids of each are their own. */
let created = 0;

/** Creates the tab of the Project at `folder`, which did not open with `error`. `retry`: see {@link UnopenedTab.fail}. */
export function createUnopenedTab(folder: string, error: unknown, start: UnopenedTabStart, retry?: () => void): UnopenedTab {
  created += 1;
  const {
    copies: [copy],
    element,
  } = copyTemplates(`unopened-tab-${created}-`, "unopened-tab-body");
  const body = copy!.firstElementChild as HTMLElement;
  const foot = document.createElement("div");
  foot.className = "project-tab-part";
  start.place(body, foot);
  const name = folderName(folder);
  const view = element<HTMLElement>("unopened-tab");
  const messages = element<HTMLElement>("unopened-tab-messages");
  const title = element<HTMLElement>("unopened-tab-title");
  const reason = element<HTMLElement>("unopened-tab-reason");
  const retryButton = element<HTMLButtonElement>("unopened-tab-retry");
  element<HTMLElement>("unopened-tab-folder-label").textContent = t("unopenedTabFolder");
  showPaths(element<HTMLElement>("unopened-tab-folder"), folder);
  retryButton.textContent = t("unopenedTabRetry");
  /** Whether Try Again had the focus when the user chose it, which it takes back if the Project still does not open. */
  let retryHadFocus = false;
  /** Why the Project did not open, written again in the reason as the tab first comes into view: an alert filled while hidden is not read out. */
  let unread: (() => void) | null = null;
  /** Whether the tab has been in view: it is created before it is shown. */
  let seen = false;
  // The title says the Project is opening until the window has tried, and why it failed once it has; the reason goes meanwhile.
  retryButton.addEventListener("click", () => {
    retryHadFocus = document.activeElement === retryButton;
    retryButton.disabled = true;
    title.textContent = t("unopenedTabOpeningTitle", { name });
    reason.hidden = true;
    reason.replaceChildren();
    start.retry();
  });

  const tab: UnopenedTab = {
    kind: "unopened",
    folder,
    body,
    foot,
    fail(failure, retryFailed) {
      // Disabled while it tried, the button may have lost the focus it had: it takes it back, unless the user moved it on.
      const focused = document.activeElement;
      const refocus = retryHadFocus && (focused === null || focused === document.body || focused === retryButton);
      retryHadFocus = false;
      title.textContent = t("unopenedTabTitle", { name });
      const say = () => reason.replaceChildren(errorView(failure, retryFailed));
      say();
      reason.hidden = false;
      unread = seen && !body.hidden && !view.hidden ? null : say;
      retryButton.disabled = false;
      if (refocus && !view.hidden) {
        retryButton.focus();
      }
    },
    showView(shown) {
      view.hidden = shown === null;
      if (!view.hidden && !body.hidden) {
        seen = true;
        unread?.();
        unread = null;
      }
    },
    describeOperation: (running) => describeOperation(running, null),
    report(failure, retryReported, offer) {
      messages.replaceChildren(errorView(failure, retryReported, offer));
    },
    close() {},
  };
  tab.fail(error, retry);
  return tab;
}
