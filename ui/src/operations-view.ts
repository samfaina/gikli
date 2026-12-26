// The long operations running, each with its progress, the hook it waits on and the way to cancel it. Their progress shows at the
// right end of the Status area's row of the window's foot, for those of the tab in view and the window's own, and in the line a
// modal dialog of a Project tab keeps above its actions, for those of its tab (progress-slot.ts). A clone shows in the tab it opened,
// in a card of its own.
//
// What shows in a slot, and when, follows progress-timeline.ts: an operation shows once it has run a while, and once shown stays a
// while, saying how it ended. The row of an operation is changed in place while it runs, so that its Cancel keeps the focus and
// the pointer. A slot is no live region: what a screen reader is told is said beside it, once for each change that matters
// (operation-announcements.ts), whether or not the slot shows it yet.

import { cancelOperation, type CoreEvent, type LongOperation, type RunningOperation } from "./core";
import { folderName, pathNodes } from "./dom";
import { SHORT_HASH_LENGTH } from "./log-details";
import { announcedChange, type AnnouncedChange } from "./operation-announcements";
import { describeOperationAction, describeOperationKind } from "./operation-in-progress";
import type { PathText } from "./path-wrap";
import { createProgressSlot, showCancel, type SlotEntry, type SlotGroupSpec } from "./progress-slot";
import { createProgressTimeline, type ProgressTimeline } from "./progress-timeline";
import { t, type StringKey } from "./strings";

/** A group of the operations a slot shows: which ones, and how it says what each does. */
export interface SlotGroup extends SlotGroupSpec {
  shows: (running: RunningOperation) => boolean;
  describe: (operation: LongOperation) => PathText;
}

export interface RunningOperations {
  /** Applies an event from the core about a long operation; it ignores any other. */
  handle(event: CoreEvent): void;
  /** Adds `running`, read from the core, to the operations events brought, except the ones that finished meanwhile. */
  merge(running: RunningOperation[]): void;
  /** The long operations running in the Repositories `shows` says yes to. A clone runs in none. */
  runningIn(shows: (root: string) => boolean): RunningOperation[];
  /**
   * The long operations running in the Repositories `shows` says yes to whose progress shows, or would, as those that ran a while:
   * what the marker of a tab turns for. One that ends at once makes it turn for nothing.
   */
  visibleIn(shows: (root: string) => boolean): RunningOperation[];
  /** The long operations running that `shows` says yes to, a clone included. */
  runningShown(shows: (running: RunningOperation) => boolean): RunningOperation[];
  /** The long operation `id`, while it runs. */
  get(id: number): RunningOperation | undefined;
  /**
   * Takes the long operation `id` as finished, as when the command that ran it returned before the event that says so came:
   * the event comes on its own way. Each slot and strip shows it no more.
   */
  ended(id: number): void;
  /** Cancels the long operation `id`, as its Cancel does. Rejects with a Failure when the core cannot. */
  cancel(id: number): Promise<void>;
  /**
   * Shows in `strip`, from now on, the long operations `shows` says yes to, each in the words `describe` gives it, a row for each,
   * at once and until it ends, and says their changes in the live region `announcer`, which goes wherever the strip goes. It is the
   * card of a clone's tab. Returns what stops it, as when the tab of the strip closes.
   */
  showIn(
    strip: HTMLElement,
    announcer: HTMLElement,
    shows: (running: RunningOperation) => boolean,
    describe: (operation: LongOperation) => PathText,
  ): () => void;
  /**
   * Makes `slot` a progress slot, which shows, from now on, the operations each of `groups` says yes to, once they ran a while and
   * for a while after they end, and says their changes in `announcer`. Returns how to show it again, as when what the groups say yes
   * to changed, and what stops it.
   */
  showSlot(slot: HTMLElement, announcer: HTMLElement, groups: SlotGroup[]): { redraw(): void; stop(): void };
  /** Shows each slot and strip again, as after a tab opened or closed, which changes which of them an operation belongs to. */
  refresh(): void;
  /**
   * Calls `listener` whenever the operations running change: one starts or ends, reports its progress or its hook, shows after
   * running a while, or the slots are shown again. Returns what stops it, as when the tab that listens closes.
   */
  onChange(listener: () => void): () => void;
}

/** A place that shows long operations, and says what changed in them in a live region. */
interface Surface {
  announcer: HTMLElement;
  /** Which operations it shows, and how it says what each does. */
  groups: { shows: (running: RunningOperation) => boolean; describe: (operation: LongOperation) => PathText }[];
  /** Shows what it shows now. */
  render(): void;
  /** The timer that empties the live region, while it says something. */
  emptying?: number;
}

/** How long what was said stays in a live region, read by then, so that it is not found there long after. */
export const SAID_FOR_MS = 15_000;

/** The row of an operation in the card of a clone's tab, made when the operation shows there and changed in place until it goes. */
interface Row {
  element: HTMLElement;
  /** Shows how `operation` stands now, as `described`, its Cancel waiting while `cancelling`. */
  update(operation: RunningOperation, described: PathText, cancelling: boolean): void;
}

/** The milliseconds a duration token of the stylesheet gives, as `400ms`; none when it gives none. */
function tokenMs(name: string): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const amount = parseFloat(value);
  if (Number.isNaN(amount)) {
    return 0;
  }
  return value.endsWith("ms") ? amount : amount * 1000;
}

/**
 * The long operations running, which the slots and strips given to `showIn` and `showSlot` show. A cancel that fails goes to
 * `report`. `now` is the clock, in ms.
 */
export function createRunningOperations(report: (error: unknown) => void, now: () => number = () => performance.now()): RunningOperations {
  /** The long operations running, by id, with the last progress each reported. */
  const running = new Map<number, RunningOperation>();
  /** The long operations that ended and still show, as how they ended, with how they stood then. */
  const ended = new Map<number, RunningOperation>();
  /** The long operations finished since the window started listening, so a late read does not show them again. */
  const finished = new Set<number>();
  /** The long operations the user asked to cancel and that have not finished yet. */
  const cancelling = new Set<number>();
  const surfaces = new Set<Surface>();
  const listeners = new Set<() => void>();
  /** The changes not said yet, each with its operation. */
  let unsaid: { operation: RunningOperation; change: AnnouncedChange }[] = [];
  /** How many rows were made, so that each row's text has an id of its own to name its bar. */
  let rowsMade = 0;
  /** When each operation shows and leaves; the stylesheet gives the times, read as each operation starts. */
  const timeline: ProgressTimeline = createProgressTimeline(() => ({
    reveal: tokenMs("--delay-progress-reveal"),
    hold: tokenMs("--duration-progress-min"),
  }));
  /** The timer that shows the slots again when an operation shows or leaves by itself. */
  let wake: number | undefined;

  function show(): void {
    surfaces.forEach((surface) => surface.render());
    listeners.forEach((listener) => listener());
    window.clearTimeout(wake);
    wake = undefined;
    const next = timeline.nextChange(now());
    if (next !== null) {
      // A moment after, so that a timer that fires early does not find the time still to come.
      wake = window.setTimeout(show, next + 1);
    }
  }

  /** The operations a slot of `groups` shows now, and how each stands. */
  function slotEntries(groups: Surface["groups"]): SlotEntry[] {
    const shown = timeline.shown(now());
    for (const id of ended.keys()) {
      if (!shown.some((entry) => entry.id === id)) {
        ended.delete(id);
      }
    }
    return shown.flatMap(({ id, phase }) => {
      const operation = running.get(id) ?? ended.get(id);
      const group = operation === undefined ? -1 : groups.findIndex((candidate) => candidate.shows(operation));
      return operation === undefined || group === -1
        ? []
        : [{ operation, phase, group, words: groups[group]!.describe(operation.operation), cancelling: cancelling.has(id) }];
    });
  }

  /** Shows in `strip` the operations of `groups`, a row for each, at once. */
  function drawStrip(strip: HTMLElement, rows: Map<number, Row>, { shows, describe }: Surface["groups"][number]): void {
    const mine = [...running.values()].filter(shows);
    strip.hidden = mine.length === 0;
    for (const [id, row] of rows) {
      if (!mine.some((operation) => operation.id === id)) {
        row.element.remove();
        rows.delete(id);
      }
    }
    mine.forEach((operation, place) => {
      let row = rows.get(operation.id);
      if (row === undefined) {
        row = createRow(operation, `operation-text-${++rowsMade}`, () => {
          if (!cancelling.has(operation.id)) {
            void cancel(operation.id).catch(report);
          }
        });
        rows.set(operation.id, row);
      }
      // Only a new row is put in: the others keep their order, and moving one would take the focus from its Cancel.
      if (strip.children[place] !== row.element) {
        strip.insertBefore(row.element, strip.children[place] ?? null);
      }
      row.update(operation, describe(operation.operation), cancelling.has(operation.id));
    });
  }

  /** Keeps what to say of an operation that went from `before` to `after`, `undefined` when it does not run. */
  function announce(before: RunningOperation | undefined, after: RunningOperation | undefined): void {
    const change = announcedChange(before, after);
    const operation = after ?? before;
    if (change === null || operation === undefined) {
      return;
    }
    // Said once what brought the change is done with it: a clone that starts is claimed by its tab, whose strip then says it.
    if (unsaid.length === 0) {
      queueMicrotask(say);
    }
    unsaid.push({ operation, change });
  }

  /** Says each change kept, in the live region of every surface that shows its operation, in that surface's words. */
  function say(): void {
    const changes = unsaid;
    unsaid = [];
    for (const surface of surfaces) {
      const { announcer } = surface;
      const said = changes.flatMap(({ operation, change }) => {
        const group = surface.groups.find((candidate) => candidate.shows(operation));
        return group === undefined ? [] : [announcement(change, group.describe(operation.operation).text)];
      });
      if (said.length > 0) {
        // Each in a block of its own, so that two said at once are not read as one sentence.
        announcer.replaceChildren(...said.map(sentenceBlock));
        window.clearTimeout(surface.emptying);
        surface.emptying = window.setTimeout(() => announcer.replaceChildren(), SAID_FOR_MS);
      }
    }
  }

  /** Changes the operation `id`, while it runs, as an event says, and shows it in each surface. */
  function change(id: number, told: Partial<Pick<RunningOperation, "progress" | "hook">>): void {
    const shown = running.get(id);
    if (shown !== undefined) {
      const before = { ...shown };
      Object.assign(shown, told);
      announce(before, shown);
      show();
    }
  }

  /** Takes the operation `id` as finished, and shows each surface without it, or saying how it ended while it stays. */
  function end(id: number): void {
    finished.add(id);
    const last = running.get(id);
    timeline.ended(id, now(), cancelling.has(id));
    if (last !== undefined) {
      ended.set(id, last);
    }
    cancelling.delete(id);
    announce(last, undefined);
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

  /** Takes the operation `started` as running, from now. */
  function start(started: RunningOperation): void {
    // An operation told twice, as a read and then its event, keeps the time it started at: what shows does not go and come back.
    if (!running.has(started.id)) {
      timeline.started(started.id, now());
    }
    ended.delete(started.id);
    running.set(started.id, started);
  }

  const runningIn: RunningOperations["runningIn"] = (shows) =>
    [...running.values()].filter(({ operation }) => operation.kind !== "clone" && shows(operation.repository.root));

  return {
    runningIn,
    visibleIn: (shows) => runningIn(shows).filter(({ id }) => timeline.isRevealed(id, now())),
    runningShown: (shows) => [...running.values()].filter(shows),
    get: (id) => running.get(id),
    ended: end,
    cancel,
    showIn(strip, announcer, shows, describe) {
      const group = { shows, describe };
      const rows = new Map<number, Row>();
      const surface: Surface = { announcer, groups: [group], render: () => drawStrip(strip, rows, group) };
      surfaces.add(surface);
      surface.render();
      return () => {
        surfaces.delete(surface);
      };
    },
    showSlot(slotElement, announcer, groups) {
      const slot = createProgressSlot(slotElement, groups, (id) => {
        if (!cancelling.has(id)) {
          void cancel(id).catch(report);
        }
      });
      const surface: Surface = { announcer, groups, render: () => slot.draw(slotEntries(groups)) };
      surfaces.add(surface);
      surface.render();
      return {
        redraw: () => surface.render(),
        stop: () => {
          surfaces.delete(surface);
          slot.dispose();
        },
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
        case "operationStarted": {
          const started: RunningOperation = {
            id: event.payload.id,
            operation: event.payload.operation,
            progress: null,
            hook: null,
            cancellable: event.payload.cancellable,
          };
          announce(running.get(started.id), started);
          start(started);
          show();
          break;
        }
        case "operationProgress":
          change(event.payload.id, { progress: event.payload.progress });
          break;
        case "operationHook":
          change(event.payload.id, { hook: event.payload.hook });
          break;
        case "operationFinished":
          end(event.payload.id);
          break;
      }
    },
    merge(read) {
      for (const operation of read) {
        if (!finished.has(operation.id) && !running.has(operation.id)) {
          announce(undefined, operation);
          start({ ...operation });
        }
      }
      show();
    },
  };
}

/** The row of `operation`, whose text takes the id `textId` and whose Cancel calls `onCancel`. */
function createRow({ cancellable }: RunningOperation, textId: string, onCancel: () => void): Row {
  const item = document.createElement("div");
  item.className = "operation";
  item.dataset.testid = "operation";
  const text = document.createElement("span");
  text.id = textId;
  const bar = document.createElement("progress");
  bar.max = 100;
  bar.setAttribute("aria-labelledby", textId);
  item.append(text, bar);
  let waiting: HTMLElement | null = null;
  let cancelButton: HTMLButtonElement | null = null;
  if (cancellable) {
    cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "button-ghost";
    cancelButton.dataset.testid = "cancel-operation";
    cancelButton.textContent = t("operationCancel");
    cancelButton.addEventListener("click", onCancel);
    item.append(cancelButton);
  }
  return {
    element: item,
    update({ progress, hook }, described, cancelling) {
      const name = described.text;
      if (progress === null) {
        text.replaceChildren(...pathNodes(t("operationStarting", { operation: name }), described.paths));
        bar.removeAttribute("value");
      } else {
        // The percent is a figure that changes while the user watches, so it is a part of its own (see The Tabular Rule in DESIGN.md).
        const percent = document.createElement("span");
        percent.className = "operation-percent";
        percent.textContent = t("operationPercent", { percent: String(progress.percent) });
        text.replaceChildren(...pathNodes(`${t("operationProgress", { operation: name, phase: progress.phase })} `, described.paths), percent);
        bar.value = progress.percent;
      }
      if (hook === null) {
        waiting?.remove();
        waiting = null;
      } else {
        if (waiting === null) {
          waiting = document.createElement("span");
          waiting.dataset.testid = "operation-hook";
          // Put in before Cancel, which stays where it is.
          item.insertBefore(waiting, cancelButton);
        }
        waiting.textContent = t("operationWaitingOnHook", { hook });
      }
      if (cancelButton === null) {
        return;
      }
      showCancel(cancelButton, name, cancelling);
    },
  };
}

/** A sentence said in a live region, as a block of its own. */
function sentenceBlock(sentence: string): HTMLElement {
  const block = document.createElement("div");
  block.textContent = sentence;
  return block;
}

/** What a screen reader is told of `change` to the operation that does `operation`. */
function announcement(change: AnnouncedChange, operation: string): string {
  switch (change.kind) {
    case "start":
      return t("operationStarting", { operation });
    case "phase":
      return t("operationProgress", { operation, phase: change.phase });
    case "hook":
      return t("operationHookAnnounced", { operation, hook: change.hook });
    case "end":
      return t("operationEnded", { operation });
  }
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
