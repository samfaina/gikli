// The lifecycle of a Project tab, and what becomes of what its actions, its dialogs, its branch selector and its events end with
// in each of its states. With it, the rest of what the order of events decides for a tab and its dialogs: whether a dialog closed
// and opened again takes what its earlier action ended with, when a modal dialog is set aside, shows again and closes, and which
// open dialog holds the tab's Operation strip. The window draws; this decides, with no DOM, as it all depends on the order of
// asynchronous events (ADR-0014).
//
// A tab is open, closing or closed. It is closing from the moment the cancels of its long operations are sent until it is taken
// out of the window or kept: while its edits are saved or the question on closing it is asked for the first time it is still
// open. It is kept when the close under way ends with the tab in place, or when its Project opens again. What an action ended
// with applies while the tab is open, waits while it is closing and is dropped once it closed, whatever started the action.

/** A view of a tab that reads what git holds of a Repository. */
export type TabRead = "changes" | "status" | "stashes" | "log" | "diff";

/** Where what an action of a tab ended with goes: the views and dialogs of a Project tab need not ask whether it is closing. */
export interface ClosingTab {
  /**
   * Runs `apply`, what shows, reads again or opens something for an action that ended: at once while the tab is open, with no
   * wait in which it could close; while it is closing, once it stays, in the order the actions ended; and never once it closed,
   * when `dropped` runs instead, if given.
   */
  whenOpen(apply: () => void, dropped?: () => void): void;
}

/** A long operation, as closing the tab it runs in depends on it. */
export interface ClosingOperation {
  id: number;
  cancellable: boolean;
}

/** What closing a tab asks of the window around it. */
export interface CloseSteps<Operation extends ClosingOperation> {
  /** Readies the tab to close, as by saving the edits of its diff. False keeps it. */
  ready(): Promise<boolean>;
  /** The long operations running that closing the tab would leave with no tab to show them. */
  running(): Operation[];
  /** Asks whether to close the tab while `running`, which is not empty, runs. */
  ask(running: () => Operation[]): Promise<boolean>;
  /** `operation`, which cannot be cancelled, is left running, as the user chose. */
  leave(operation: Operation): void;
  cancel(operation: Operation): Promise<unknown>;
  /** A cancel failed, which keeps the tab. */
  failed(error: unknown): void;
  /** Takes the tab out of the window. It calls {@link TabLifecycle.closed}. */
  remove(): void;
}

export interface TabLifecycle extends ClosingTab {
  isClosed(): boolean;
  /**
   * An event of the tab, or an action that ended, asks to read `view` of the Repository at `root` again, which `read` does: at
   * once while the tab is open, and never once it closed. While it is closing, the reads are merged by Repository and view, and
   * each runs once when the tab stays, after everything its actions ended with was applied.
   */
  read(root: string, view: TabRead, read: () => void): void;
  /**
   * Closes the tab: once it is ready and, while long operations run, once the user chose to cancel them, asking again about one
   * that started meanwhile. Says whether the tab closed. A close asked while another is under way joins it.
   */
  requestClose<Operation extends ClosingOperation>(steps: CloseSteps<Operation>): Promise<boolean>;
  /** The tab stays, as when its Project opens again: the close under way, if any, asks nothing more and ends with it kept. */
  keep(): void;
  /** The tab was taken out of the window: it closed, or gave way to another tab that shows its Project. */
  closed(): void;
}

export function tabLifecycle(): TabLifecycle {
  let gone = false;
  /** The close under way, or null while none is. */
  let close: { done: Promise<boolean> } | null = null;
  /** Whether the tab is closing. */
  let closing = false;
  /** Whether what was held while the tab was closing is being applied, whose reads wait for the end of it. */
  let applying = false;
  const held: { apply: () => void; dropped: (() => void) | undefined }[] = [];
  /** The reads asked while closing or applying, by Repository and view, in the order first asked. */
  const reads = new Map<string, () => void>();

  /** Runs `act` so that one that throws does not stop those held after it. */
  function run(act: () => void): void {
    try {
      act();
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }

  function keep(): void {
    close = null;
    if (!closing) {
      return;
    }
    closing = false;
    applying = true;
    while (held.length > 0) {
      run(held.shift()!.apply);
    }
    applying = false;
    const due = [...reads.values()];
    reads.clear();
    due.forEach(run);
  }

  async function closeAttempt<Operation extends ClosingOperation>(
    attempt: { done: Promise<boolean> },
    steps: CloseSteps<Operation>,
  ): Promise<boolean> {
    if (!(await steps.ready())) {
      return false;
    }
    /** The operations already cancelled, which may still run a moment before they finish. */
    const cancelled = new Set<number>();
    /** The operations that cannot be cancelled and that the user chose to leave running. */
    const left = new Set<number>();
    const running = (): Operation[] => steps.running().filter(({ id }) => !cancelled.has(id) && !left.has(id));
    for (;;) {
      // Asked first on every turn, so that a tab kept meanwhile is not asked about again.
      if (gone || close !== attempt) {
        return gone;
      }
      if (running().length === 0) {
        steps.remove();
        return true;
      }
      const answer = await steps.ask(running);
      if (gone || close !== attempt) {
        return gone;
      }
      if (!answer) {
        return false;
      }
      // What runs now: the question followed it, so an operation that started as the user answered is asked about in turn.
      const cancellable: Operation[] = [];
      for (const operation of running()) {
        if (operation.cancellable) {
          cancellable.push(operation);
        } else {
          left.add(operation.id);
          steps.leave(operation);
        }
      }
      if (cancellable.length === 0) {
        continue;
      }
      cancellable.forEach(({ id }) => cancelled.add(id));
      // An action whose operation is cancelled may end before the cancel returns, or while the question is back.
      closing = true;
      try {
        await Promise.all(cancellable.map((operation) => steps.cancel(operation)));
      } catch (error) {
        steps.failed(error);
        return false;
      }
    }
  }

  return {
    isClosed: () => gone,
    whenOpen(apply, dropped) {
      if (gone) {
        dropped?.();
      } else if (closing) {
        held.push({ apply, dropped });
      } else {
        apply();
      }
    },
    read(root, view, read) {
      if (gone) {
        return;
      }
      if (closing || applying) {
        reads.set(`${view}\n${root}`, read);
      } else {
        read();
      }
    },
    requestClose(steps) {
      if (gone) {
        return Promise.resolve(true);
      }
      if (close !== null) {
        return close.done;
      }
      const attempt = { done: Promise.resolve(false) };
      close = attempt;
      attempt.done = closeAttempt(attempt, steps).finally(() => {
        // Not when the tab was kept meanwhile, which may have started another close since.
        if (close === attempt) {
          keep();
        }
      });
      return attempt.done;
    },
    keep,
    closed() {
      if (gone) {
        return;
      }
      gone = true;
      close = null;
      closing = false;
      reads.clear();
      for (const { dropped } of held.splice(0)) {
        if (dropped !== undefined) {
          run(dropped);
        }
      }
    },
  };
}

/** The action of a dialog that started while it showed something. */
export interface DialogAction {
  /** Whether the dialog still shows what started it: not once it closed, opened again or turned to something else. */
  inDialog(): boolean;
  /** The action ended. */
  end(): void;
}

/**
 * Tells what a dialog shows apart from what it showed before, so that an action that ends after its dialog was closed and opened
 * again on the same Repository lands in neither.
 */
export interface DialogOpenings {
  /** The dialog shows something anew, or nothing: it opened, closed or turned to something else. */
  renew(): void;
  /** Tells, later, whether the dialog still shows what it shows now, as for the answer of a read. */
  current(): () => boolean;
  /** An action starts from what the dialog shows now. */
  start(): DialogAction;
  /** Whether an action it started runs, whatever the dialog shows now. */
  running(): boolean;
}

export function dialogOpenings(): DialogOpenings {
  let shown = 0;
  let running = 0;
  const current = (): (() => boolean) => {
    const then = shown;
    return () => then === shown;
  };
  return {
    renew() {
      shown += 1;
    },
    current,
    start() {
      let ended = false;
      running += 1;
      return {
        inDialog: current(),
        end() {
          if (!ended) {
            ended = true;
            running -= 1;
          }
        },
      };
    },
    running: () => running > 0,
  };
}

/**
 * The showing of a modal dialog, which shows only while its Project tab is in view: one open while its tab leaves the view is set
 * aside, off the screen, until the tab is back. `Control` is what has the focus or takes it.
 */
export interface ModalShowing<Control> {
  isOpen(): boolean;
  /** Whether it is open and waits for its tab to come into view. */
  waits(): boolean;
  /**
   * The page opens it, to start on `start`, while its tab is out of view or not: it shows now, it waits, or, open already on
   * screen, it takes the focus again.
   */
  opens(start: Control, outOfView: boolean): "show" | "wait" | "focus";
  /** Its tab left the view while it had the focus on `focused`, if it had it. Says whether to take it off the screen. */
  leavesView(onScreen: boolean, focused: Control | null): boolean;
  /**
   * Its tab is back: what it shows again with, the control it starts on when it never showed, or else what had the focus. Null
   * when it was not waiting.
   */
  comesBack(): { start: Control } | { focused: Control | null } | null;
  /**
   * The `close` event of the dialog, which comes a moment after it closed: "dismiss" when the browser closed it, rather than the
   * page or its being set aside, so that it does what its safest action does.
   */
  closeEvent(onScreen: boolean, connected: boolean): "ignore" | "dismiss";
  /** Whether it shows again after that: its safest action left it open, as while its action runs. */
  reshows(onScreen: boolean): boolean;
  /** The page closes it. Says whether it was open. */
  closes(): boolean;
}

export function modalShowing<Control>(): ModalShowing<Control> {
  let open = false;
  let waiting = false;
  /** Whether it is being set aside, so that the `close` event of that does not close it. */
  let settingAside = false;
  /** Where it starts once it shows, while it has not shown yet. */
  let unshown: { start: Control } | null = null;
  let focusedAside: Control | null = null;
  return {
    isOpen: () => open,
    waits: () => waiting,
    opens(start, outOfView) {
      const already = open;
      if (!already) {
        open = true;
        waiting = outOfView;
      }
      if (waiting) {
        unshown = { start };
        return "wait";
      }
      return already ? "focus" : "show";
    },
    leavesView(onScreen, focused) {
      if (!open || waiting) {
        return false;
      }
      waiting = true;
      focusedAside = focused;
      settingAside ||= onScreen;
      return onScreen;
    },
    comesBack() {
      if (!waiting) {
        return null;
      }
      waiting = false;
      const showing = unshown ?? { focused: focusedAside };
      unshown = null;
      focusedAside = null;
      return showing;
    },
    closeEvent(onScreen, connected) {
      if (settingAside) {
        settingAside = false;
        return "ignore";
      }
      return onScreen || waiting || !open || !connected ? "ignore" : "dismiss";
    },
    reshows: (onScreen) => open && !onScreen && !waiting,
    closes() {
      const was = open;
      open = false;
      waiting = false;
      unshown = null;
      focusedAside = null;
      return was;
    },
  };
}

/**
 * Which modal dialog of a tab holds its Operation strip, as everything behind a modal dialog is out of reach: the topmost of
 * those open, or none, when the strip goes back where it belongs.
 */
export interface StripHolder<Dialog> {
  /** `dialog` opened, on top of the others, or closed, as also when it is set aside. */
  changed(dialog: Dialog, open: boolean): void;
  holder(): Dialog | null;
}

export function stripHolder<Dialog>(): StripHolder<Dialog> {
  const open: Dialog[] = [];
  return {
    changed(dialog, isOpen) {
      const at = open.indexOf(dialog);
      if (at !== -1) {
        open.splice(at, 1);
      }
      if (isOpen) {
        open.push(dialog);
      }
    },
    holder: () => open.at(-1) ?? null,
  };
}
