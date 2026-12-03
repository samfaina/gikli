// The long operations running, each with its progress, the hook it waits on and the way to cancel it, in a strip above the status
// area: always in view and never in the way.

import { cancelOperation, type CoreEvent, type LongOperation, type RunningOperation } from "./core";
import { SHORT_HASH_LENGTH } from "./log-details";
import { describeOperationAction, describeOperationKind } from "./operation-in-progress";
import { t } from "./strings";

/** What a view of running operations knows: which run, which finished, and which it asked to cancel. */
export interface OperationsState {
  /** The long operations running, by id, with the last progress each reported. */
  running: Map<number, RunningOperation>;
  /** The long operations finished since the view started listening, so a late read does not show them again. */
  finished: Set<number>;
  /** The long operations the view asked to cancel and that have not finished yet. */
  cancelling: Set<number>;
}

export interface OperationsView {
  /** Applies an event from the core about a long operation; it ignores any other. */
  handle(event: CoreEvent): void;
  /** Adds `running`, read from the core, to the operations events brought, except the ones that finished meanwhile. */
  merge(running: RunningOperation[]): void;
  /** Gives up what it knows, for another view to show from then on; it shows nothing more. */
  handOver(): OperationsState;
}

/** The running operations in `view`, starting from `state` when another view handed it over. A cancel that fails goes to `report`. */
export function createOperationsView(view: HTMLElement, report: (error: unknown) => void, state?: OperationsState): OperationsView {
  let { running, finished, cancelling } = state ?? { running: new Map(), finished: new Set(), cancelling: new Set() };

  function show(): void {
    view.hidden = running.size === 0;
    view.replaceChildren(...[...running.values()].map(operationView));
  }

  function operationView({ id, operation, progress, hook, cancellable }: RunningOperation): HTMLElement {
    const item = document.createElement("div");
    item.className = "operation";
    item.dataset.testid = "operation";
    const name = describeOperation(operation);
    const text = document.createElement("span");
    text.textContent =
      progress === null
        ? t("operationStarting", { operation: name })
        : t("operationProgress", { operation: name, phase: progress.phase, percent: String(progress.percent) });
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
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "button-ghost";
      cancel.dataset.testid = "cancel-operation";
      cancel.textContent = t("operationCancel");
      cancel.disabled = cancelling.has(id);
      cancel.addEventListener("click", () => {
        cancelling.add(id);
        show();
        void cancelOperation(id).catch(report);
      });
      item.append(cancel);
    }
    return item;
  }

  show();
  return {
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
          finished.add(event.payload.id);
          cancelling.delete(event.payload.id);
          running.delete(event.payload.id);
          show();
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
    handOver() {
      const given = { running, finished, cancelling };
      running = new Map();
      finished = new Set();
      cancelling = new Set();
      show();
      return given;
    },
  };
}

function describeOperation(operation: LongOperation): string {
  switch (operation.kind) {
    case "clone":
      return t("operationClone", { url: operation.url });
    case "addFiles":
      return t("operationAddFiles", { root: operation.repository.root });
    case "unstageFiles":
      return t("operationUnstageFiles", { root: operation.repository.root });
    case "rollbackFiles":
      return t("operationRollbackFiles", { root: operation.repository.root });
    case "commitFiles":
      return t("operationCommitFiles", { root: operation.repository.root });
    case "fetchRestOfHistory":
      return t("operationFetchRestOfHistory", { root: operation.repository.root, remote: operation.remote });
    case "fetchAll":
      return t("operationFetchAll", { root: operation.repository.root });
    case "fetchBranch":
      return t("operationFetchBranch", { root: operation.repository.root, remote: operation.remote, branch: operation.branch });
    case "fetchRemote":
      return t("operationFetchRemote", { root: operation.repository.root, remote: operation.remote });
    case "push":
      return t("operationPush", { root: operation.repository.root, remote: operation.remote, branch: operation.branch });
    case "pull":
      return t("operationPull", { root: operation.repository.root, remote: operation.remote, branch: operation.branch });
    case "merge":
      return t("operationMerge", { root: operation.repository.root, branch: operation.branch });
    case "cherryPick":
      return operation.commits === 1
        ? t("operationCherryPickOne", { root: operation.repository.root })
        : t("operationCherryPick", { root: operation.repository.root, count: String(operation.commits) });
    case "revert":
      return t("operationRevert", { root: operation.repository.root, hash: operation.commit.slice(0, SHORT_HASH_LENGTH) });
    case "checkOut":
      return t("operationCheckOut", { root: operation.repository.root, target: operation.target });
    case "deleteRemoteBranch":
      return t("operationDeleteRemoteBranch", { root: operation.repository.root, remote: operation.remote, branch: operation.branch });
    case "takeOperationAction":
      return t("operationTakeAction", {
        action: describeOperationAction(operation.action),
        operation: describeOperationKind(operation.operation),
        root: operation.repository.root,
      });
    case "resolveConflicts":
      return t("operationResolveConflicts", { root: operation.repository.root });
    case "applyStash":
      return t("operationApplyStash", { root: operation.repository.root });
  }
}
