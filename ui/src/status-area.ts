// The status area: always in view, it shows what HEAD of the Repository in view is on and how far the current branch is from its
// upstream. The core reads them; this only draws them. What HEAD is on opens the branch selector. It reads every Repository of the
// Project, and with each what HEAD is on, the operation half done there, which the operation's banner and the marks of the tab show.

import { currentBranch, type CurrentBranch, type Repository, type Upstream } from "./core";
import { type Elements } from "./dom";
import { SHORT_HASH_LENGTH } from "./log-details";
import type { OperationsHost } from "./operation-in-progress";
import { t } from "./strings";

export interface StatusArea {
  /** Reads the status of `repositories`, in place of the ones read before, and shows the one at `inView`. */
  show(repositories: Repository[], inView: string | null): void;
  /** Shows the status of the Repository at `inView` alone. */
  showOnly(inView: string | null): void;
  /** Reads again the status of the Repository at `root`, if it is shown, or of every one shown. */
  refresh(root?: string): void;
  /** Says on what HEAD of the Repository at `root` is on that its Branch selector is open, and on none with null. */
  markOpen(root: string | null): void;
  /** What HEAD is on of the Repository in view, which opens the selector, or null while it does not show. */
  opener(): HTMLElement | null;
}

/** One Repository the status area shows, with its branch button and the number of its latest read. */
interface ShownRepository {
  repository: Repository;
  view: HTMLElement;
  /**
   * What HEAD is on, which opens the branch selector. A read that shows what HEAD is on keeps it in the page: a browser drops a click
   * whose target left the page between the press and the release, as a read the changes watcher starts just after a checkout would make
   * it do (issue #154).
   */
  branch: HTMLButtonElement;
  latestRead: number;
}

export function createStatusArea(
  element: Elements,
  describeError: (error: unknown) => string,
  openBranches: (repository: Repository) => void,
  operations: OperationsHost,
): StatusArea {
  const view = element<HTMLElement>("status-area");
  /** The id of the branch selector what HEAD is on opens. */
  const branchSelector = element<HTMLElement>("branch-selector").id;
  /** Each Repository shown, by root. */
  let shown = new Map<string, ShownRepository>();
  /** The root of the Repository whose Branch selector is open, or null. */
  let openOn: string | null = null;

  function show(repositories: Repository[], inView: string | null): void {
    shown = new Map(
      repositories.map((repository) => {
        const item = document.createElement("span");
        item.className = "status-repository";
        item.dataset.testid = "current-branch";
        item.dataset.root = repository.root;
        item.title = repository.root;
        return [repository.root, { repository, view: item, branch: branchButton(branchSelector, () => openBranches(repository)), latestRead: 0 }];
      }),
    );
    view.replaceChildren(...[...shown.values()].map(({ view: item }) => item));
    markOpen(openOn);
    showOnly(inView);
    refresh();
  }

  function showOnly(inView: string | null): void {
    for (const [root, { view: item }] of shown) {
      item.hidden = root !== inView;
    }
    view.hidden = inView === null || !shown.has(inView);
  }

  function refresh(root?: string): void {
    for (const entry of shown.values()) {
      if (root === undefined || entry.repository.root === root) {
        void read(entry);
      }
    }
  }

  /**
   * Reads what HEAD of the Repository of `entry` is on, and the operation half done there, which `operations` shows; an answer an
   * earlier read gives late is dropped.
   */
  async function read(entry: ShownRepository): Promise<void> {
    const reading = ++entry.latestRead;
    const { repository } = entry;
    let answer: { head: CurrentBranch } | { error: unknown };
    try {
      const [head] = await Promise.all([currentBranch(repository), operations.read(repository)]);
      answer = { head };
    } catch (error) {
      answer = { error };
    }
    if (entry.latestRead !== reading || shown.get(entry.repository.root) !== entry) {
      return;
    }
    if ("error" in answer) {
      entry.view.replaceChildren(part("status-error", describeError(answer.error)));
      return;
    }
    redraw(entry, showHead(entry.branch, answer.head));
  }

  function markOpen(root: string | null): void {
    openOn = root;
    for (const { repository, branch } of shown.values()) {
      branch.setAttribute("aria-expanded", String(repository.root === root));
    }
  }

  function opener(): HTMLElement | null {
    const branch = [...shown.values()].find(({ view: item }) => !item.hidden)?.branch;
    return branch !== undefined && branch.getClientRects().length > 0 ? branch : null;
  }

  return { show, showOnly, refresh, markOpen, opener };
}

/** Shows the branch button of `entry` and `after` in its view, without taking the button out of the page if it is in. */
function redraw(entry: ShownRepository, after: HTMLElement[]): void {
  const { view, branch } = entry;
  if (branch.parentNode !== view) {
    view.replaceChildren(branch, ...after);
    return;
  }
  for (const child of [...view.children]) {
    if (child !== branch) {
      child.remove();
    }
  }
  branch.after(...after);
}

/** The button that shows what HEAD is on, and opens the branch selector, whose id is `selector`, with `open`. */
function branchButton(selector: string, open: () => void): HTMLButtonElement {
  const branch = document.createElement("button");
  branch.type = "button";
  branch.className = "status-branch";
  branch.dataset.testid = "status-branch";
  branch.setAttribute("aria-haspopup", "dialog");
  branch.setAttribute("aria-controls", selector);
  branch.addEventListener("click", open);
  return branch;
}

/**
 * Shows the current branch, or the commit of a detached HEAD, on `branch`, and returns how far the
 * branch is from its upstream.
 */
function showHead(branch: HTMLButtonElement, head: CurrentBranch): HTMLElement[] {
  const name = head.kind === "detached" ? t("statusDetached", { hash: head.hash.slice(0, SHORT_HASH_LENGTH) }) : head.name;
  // Its text is only set when it changes, as the text the user presses on is part of the click too, and its tooltip with it: the
  // tooltip moves the title aside while the pointer is on the button, which a read then would take for a change. The tooltip says
  // the whole name, which the bullet cuts short with an ellipsis when it is long.
  if (branch.textContent !== name) {
    branch.textContent = name;
    branch.title = t("statusOpenBranches", { name });
  }
  branch.dataset.head = head.kind === "detached" ? "detached" : "branch";
  return head.kind === "detached" ? [] : [upstreamPart(head.upstream)];
}

function upstreamPart(upstream: Upstream | null): HTMLElement {
  if (upstream === null) {
    return part("status-upstream", t("statusNoUpstream"));
  }
  if (upstream.commits === null) {
    return part("status-upstream", t("statusUpstreamGone", { upstream: upstream.name }));
  }
  const { incoming, outgoing } = upstream.commits;
  const counts = part("status-counts", t("statusCounts", { incoming: String(incoming), outgoing: String(outgoing) }));
  counts.className = "status-counts";
  counts.dataset.incoming = String(incoming);
  counts.dataset.outgoing = String(outgoing);
  counts.title = t("statusCountsTitle", { incoming: String(incoming), outgoing: String(outgoing), upstream: upstream.name });
  return counts;
}

function part(testId: string, text: string): HTMLElement {
  const span = document.createElement("span");
  span.dataset.testid = testId;
  span.textContent = text;
  return span;
}
