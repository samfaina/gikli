// The long operations running, each with its progress, the hook it waits on and the way to cancel it. Each shows in a strip
// above the Status area of the Project tab whose Project holds its Repository, always in view there and never in the way; a
// clone shows in the tab it opened, and an operation no open tab shows, in the window's own strip.

import { cancelOperation, type CoreEvent, type LongOperation, type RunningOperation } from "./core";
import { folderName, pathNodes } from "./dom";
import { SHORT_HASH_LENGTH } from "./log-details";
import { describeOperationAction, describeOperationKind } from "./operation-in-progress";
import type { PathText } from "./path-wrap";
import { t, type StringKey } from "./strings";

export interface RunningOperations {
  /** Applies an event from the core about a long operation; it ignores any other. */
  handle(event: CoreEvent): void;
  /** Adds `running`, read from the core, to the operations events brought, except the ones that finished meanwhile. */
  merge(running: RunningOperation[]): void;
  /** The long operations running in the Repositories `shows` says yes to. A clone runs in none. */
  runningIn(shows: (root: string) => boolean): RunningOperation[];
  /** The long operations running that `shows` says yes to, a clone included: what a strip with that `shows` shows. */
  runningShown(shows: (running: RunningOperation) => boolean): RunningOperation[];
  /** The long operation `id`, while it runs. */
  get(id: number): RunningOperation | undefined;
  /**
   * Takes the long operation `id` as finished, as when the command that ran it returned before the event that says so came:
   * the event comes on its own way. Each strip shows it no more.
   */
  ended(id: number): void;
  /** Cancels the long operation `id`, as its Cancel does. Rejects with a Failure when the core cannot. */
  cancel(id: number): Promise<void>;
  /**
   * Shows in the strip `view`, from now on, the long operations `shows` says yes to, each in the words `describe` gives it.
   * Returns what stops it, as when the tab of the strip closes.
   */
  showIn(view: HTMLElement, shows: (running: RunningOperation) => boolean, describe: (operation: LongOperation) => PathText): () => void;
  /** Shows each strip again, as after a tab opened or closed, which changes which strip an operation belongs to. */
  refresh(): void;
  /**
   * Calls `listener` whenever the operations running change: one starts or ends, reports its progress or its hook, or the strips are
   * shown again. Returns what stops it, as when the tab that listens closes.
   */
  onChange(listener: () => void): () => void;
}

/** One strip of operations, with which operations it shows and how it says what each does. */
interface Strip {
  view: HTMLElement;
  shows: (running: RunningOperation) => boolean;
  describe: (operation: LongOperation) => PathText;
}

/** The long operations running, which the strips given to `showIn` show. A cancel that fails goes to `report`. */
export function createRunningOperations(report: (error: unknown) => void): RunningOperations {
  /** The long operations running, by id, with the last progress each reported. */
  const running = new Map<number, RunningOperation>();
  /** The long operations finished since the window started listening, so a late read does not show them again. */
  const finished = new Set<number>();
  /** The long operations the user asked to cancel and that have not finished yet. */
  const cancelling = new Set<number>();
  const strips = new Set<Strip>();
  const listeners = new Set<() => void>();

  function show(): void {
    strips.forEach(draw);
    listeners.forEach((listener) => listener());
  }

  function draw({ view, shows, describe }: Strip): void {
    const mine = [...running.values()].filter(shows);
    view.hidden = mine.length === 0;
    view.replaceChildren(...mine.map((operation) => operationView(operation, describe)));
  }

  function operationView({ id, operation, progress, hook, cancellable }: RunningOperation, describe: Strip["describe"]): HTMLElement {
    const item = document.createElement("div");
    item.className = "operation";
    item.dataset.testid = "operation";
    const described = describe(operation);
    const name = described.text;
    const text = document.createElement("span");
    if (progress === null) {
      text.append(...pathNodes(t("operationStarting", { operation: name }), described.paths));
    } else {
      // The percent is a figure that changes while the user watches, so it is a part of its own (see The Tabular Rule in DESIGN.md).
      const percent = document.createElement("span");
      percent.className = "operation-percent";
      percent.textContent = t("operationPercent", { percent: String(progress.percent) });
      text.append(...pathNodes(`${t("operationProgress", { operation: name, phase: progress.phase })} `, described.paths), percent);
    }
    const bar = document.createElement("progress");
    bar.max = 100;
    if (progress !== null) {
      bar.value = progress.percent;
    }
    item.append(text, bar);
    if (hook !== null) {
      const waiting = document.createElement("span");
      waiting.dataset.testid = "operation-hook";
      waiting.textContent = t("operationWaitingOnHook", { hook });
      item.append(waiting);
    }
    if (cancellable) {
      const cancelButton = document.createElement("button");
      cancelButton.type = "button";
      cancelButton.className = "button-ghost";
      cancelButton.dataset.testid = "cancel-operation";
      cancelButton.textContent = t("operationCancel");
      // Named after its operation, so it is not taken for the Cancel of a dialog it shows in.
      cancelButton.setAttribute("aria-label", t("operationCancelNamed", { operation: name }));
      cancelButton.title = t("operationCancelNamed", { operation: name });
      cancelButton.disabled = cancelling.has(id);
      cancelButton.addEventListener("click", () => void cancel(id).catch(report));
      item.append(cancelButton);
    }
    return item;
  }

  /** Takes the operation `id` as finished, and shows each strip without it. */
  function end(id: number): void {
    finished.add(id);
    cancelling.delete(id);
    running.delete(id);
    show();
  }

  /** Cancels the operation `id`, with its Cancel disabled meanwhile. A cancel that fails gives the user its Cancel back. */
  async function cancel(id: number): Promise<void> {
    cancelling.add(id);
    show();
    try {
      await cancelOperation(id);
    } catch (error) {
      cancelling.delete(id);
      show();
      throw error;
    }
  }

  return {
    runningIn: (shows) =>
      [...running.values()].filter(({ operation }) => operation.kind !== "clone" && shows(operation.repository.root)),
    runningShown: (shows) => [...running.values()].filter(shows),
    get: (id) => running.get(id),
    ended: end,
    cancel,
    showIn(view, shows, describe) {
      const strip = { view, shows, describe };
      strips.add(strip);
      draw(strip);
      return () => {
        strips.delete(strip);
      };
    },
    refresh: show,
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    handle(event) {
      switch (event.event) {
        case "operationStarted":
          running.set(event.payload.id, {
            id: event.payload.id,
            operation: event.payload.operation,
            progress: null,
            hook: null,
            cancellable: event.payload.cancellable,
          });
          show();
          break;
        case "operationProgress": {
          const shown = running.get(event.payload.id);
          if (shown !== undefined) {
            shown.progress = event.payload.progress;
            show();
          }
          break;
        }
        case "operationHook": {
          const shown = running.get(event.payload.id);
          if (shown !== undefined) {
            shown.hook = event.payload.hook;
            show();
          }
          break;
        }
        case "operationFinished":
          end(event.payload.id);
          break;
      }
    },
    merge(read) {
      for (const operation of read) {
        if (!finished.has(operation.id) && !running.has(operation.id)) {
          running.set(operation.id, { ...operation });
        }
      }
      show();
    },
  };
}

/**
 * How the tab of the Project at `folder`, which holds `repositories` Repositories, names the Repository at `root`: not at all
 * when it is the Project's only one, as the tab names the Project; else by its path in the Project's folder.
 */
export function repositoryInProject(folder: string, repositories: number, root: string): string | null {
  return repositories <= 1 ? null : pathInProject(folder, root);
}

/** The Repository at `root` by its path in the folder of the Project at `folder`, or by its folder's name when it is that folder. */
export function pathInProject(folder: string, root: string): string {
  const base = folder.replace(/[\\/]+$/, "");
  const inside = root.startsWith(base) && /^[\\/]./.test(root.slice(base.length)) ? root.slice(base.length + 1) : "";
  return inside === "" ? folderName(root) : inside;
}

/**
 * What `operation` does, in a few words, naming `repository` as the Repository it runs in, or naming none when `repository` is
 * null, as where the tab names the Project and it holds that one Repository. Its paths, the Repository's and a clone's URL, are
 * the ones that break after a separator where the words are drawn.
 */
export function describeOperation(operation: LongOperation, repository: string | null): PathText {
  const said = (alone: StringKey, within: StringKey, values: Record<string, string> = {}): PathText => ({
    text: repository === null ? t(alone, values) : t(within, { ...values, repository }),
    paths: repository === null ? [] : [repository],
  });
  switch (operation.kind) {
    case "clone":
      return { text: t("operationClone", { url: operation.url }), paths: [operation.url] };
    case "addFiles":
      return said("operationAddFiles", "operationAddFilesIn");
    case "unstageFiles":
      return said("operationUnstageFiles", "operationUnstageFilesIn");
    case "rollbackFiles":
      return said("operationRollbackFiles", "operationRollbackFilesIn");
    case "commitFiles":
      return said("operationCommitFiles", "operationCommitFilesIn");
    case "fetchRestOfHistory":
      return said("operationFetchRestOfHistory", "operationFetchRestOfHistoryIn", { remote: operation.remote });
    case "fetchAll":
      return said("operationFetchAll", "operationFetchAllIn");
    case "fetchBranch":
      return said("operationFetchBranch", "operationFetchBranchIn", { remote: operation.remote, branch: operation.branch });
    case "fetchRemote":
      return said("operationFetchRemote", "operationFetchRemoteIn", { remote: operation.remote });
    case "push":
      return said("operationPush", "operationPushIn", { remote: operation.remote, branch: operation.branch });
    case "pull":
      return said("operationPull", "operationPullIn", { remote: operation.remote, branch: operation.branch });
    case "merge":
      return said("operationMerge", "operationMergeIn", { branch: operation.branch });
    case "cherryPick":
      return operation.commits === 1
        ? said("operationCherryPickOne", "operationCherryPickOneIn")
        : said("operationCherryPick", "operationCherryPickIn", { count: String(operation.commits) });
    case "revert":
      return said("operationRevert", "operationRevertIn", { hash: operation.commit.slice(0, SHORT_HASH_LENGTH) });
    case "checkOut":
      return said("operationCheckOut", "operationCheckOutIn", { target: operation.target });
    case "deleteRemoteBranch":
      return said("operationDeleteRemoteBranch", "operationDeleteRemoteBranchIn", { remote: operation.remote, branch: operation.branch });
    case "takeOperationAction":
      return said("operationTakeAction", "operationTakeActionIn", {
        action: describeOperationAction(operation.action),
        operation: describeOperationKind(operation.operation),
      });
    case "resolveConflicts":
      return said("operationResolveConflicts", "operationResolveConflictsIn");
    case "applyStash":
      return said("operationApplyStash", "operationApplyStashIn");
  }
}
