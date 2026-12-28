// The notices of a Project tab: its notifications, and why an action with no place of its own failed, over the bottom left of the
// view in view, the newest at the bottom. They take no room in the layout. News folds in time into a count in the foot, which opens
// the list of those folded in the same place. Which ones fold, and when, is decided in `notice-folding.ts`, and the room they leave
// to what they cover is in `notice-room.ts`. This draws them; the tab says what a notification says and does what its actions do.

import type { Notification, NotificationAction } from "./core";
import { pathNodes, tabStops, type Elements } from "./dom";
import { errorContent, type FailureOffer } from "./failures";
import { icon, iconButton } from "./icons";
import { messageActions, TONE_ICONS, type Tone } from "./message-in-place";
import { isModalOpen } from "./modal-dialog";
import { noticeFolding } from "./notice-folding";
import { createNoticeRoom } from "./notice-room";
import { focusOnRedraw } from "./notification-focus";
import type { PathText } from "./path-wrap";
import { t } from "./strings";

const NOTIFICATION_TONES: Record<Notification["kind"]["kind"], Tone> = {
  hookNotFinished: "warning",
  hookFailed: "warning",
  branchesDeleted: "info",
  conflictsUnresolved: "warning",
  historyRewritten: "info",
  stashKept: "warning",
};

/** What the notices need of their tab. */
export interface NoticesHost {
  /** The view in view, which the notices show over. */
  view(): HTMLElement;
  describe(notification: Notification): PathText;
  /** The button that takes `action` of `notification`. */
  actionButton(notification: Notification, action: NotificationAction): HTMLButtonElement;
  dismiss(notification: Notification): void;
  /** Where the focus goes once no notice is left to take it. */
  past(): HTMLElement | null;
}

/** Why an action failed, and what shows with it. */
export interface FailedAction {
  error: unknown;
  /** What failed, where the error does not name it, as the branch of a checkout: the first line of the notice. */
  title?: string;
  /** The root of the Repository it was about, with which it shows; left out, it shows with every one. */
  root?: string;
  retry?: (() => void) | undefined;
  offer?: FailureOffer | undefined;
}

export interface Notices {
  /** `notification` was raised, or, raised before, says something else now. */
  notify(notification: Notification): void;
  /** Takes away the notification `id`, and why its last action failed. */
  remove(id: number): void;
  /** Shows why `action` failed, in place of why it failed before. */
  fail(action: string, failed: FailedAction): void;
  /** Takes away why the actions that `matches` picks failed, as the next try of one starts. */
  clear(matches: string | ((action: string) => boolean)): void;
  /** Draws the notices again with the Repository at `root` in view: what they say may name theirs in another way. */
  draw(root: string | null): void;
  /** Whether the notices can be seen: the tab in view, the window in front and no modal dialog open. */
  inSight(seen: boolean): void;
  /** What lies over them now, as the Branch selector, by its box in the window, or null: news under it waits, as out of sight. */
  cover(box: DOMRect | null): void;
  /** The buttons of the actions of the notification `id`, as it is drawn now. */
  buttons(id: number): HTMLButtonElement[];
  /** Whether an action of the notification `id` runs: its buttons wait, and it stays in view. */
  busy(id: number, running: boolean): void;
  /** Where the focus goes when what had it in the notices is gone: their first control, or past them once none shows. */
  next(): HTMLElement | null;
  close(): void;
}

/** The notice of a notification, and what it was drawn from. */
interface NotificationNotice {
  kind: "notification";
  view: HTMLElement;
  notification: Notification;
  drawnFrom: string;
}

/** The notice of why an action failed. */
interface FailureNotice {
  kind: "failure";
  view: HTMLElement;
  action: string;
  root: string | undefined;
}

type Notice = NotificationNotice | FailureNotice;

/** What the names of the actions of the notifications start with. */
export const NOTIFICATION_ACTIONS = "notification ";

/** What the actions of the notification `id` go by, all of them: the next one takes away why the last failed. */
export function actionsOf(id: number): string {
  return `${NOTIFICATION_ACTIONS}${id}`;
}

export function createNotices(element: Elements, host: NoticesHost): Notices {
  const root = element<HTMLElement>("notices");
  const stack = element<HTMLElement>("notifications");
  const list = element<HTMLElement>("folded-notifications");
  const count = element<HTMLButtonElement>("notifications-count");
  const announcer = element<HTMLElement>("notices-announcer");
  stack.setAttribute("aria-label", t("notificationsTitle"));
  list.setAttribute("aria-label", t("foldedNotificationsTitle"));
  count.setAttribute("aria-controls", list.id);
  count.setAttribute("aria-expanded", "false");

  /** Every notice, by the number it came as. */
  const notices = new Map<number, Notice>();
  let came = 0;
  /** The number of the notice of each notification, by its id. */
  const numbers = new Map<number, number>();
  /** Those on their way to the count, which still show. */
  const leaving = new Set<number>();
  /** The notifications not announced yet, by number: each is once, when it can be seen. */
  const toAnnounce = new Set<number>();
  let seen = false;
  let repository: string | null = null;
  /** Ends what the open list listens to; null while it is closed. */
  let open: AbortController | null = null;
  /** The box of what lies over the notices, or null. */
  let covering: DOMRect | null = null;
  /** The tab closed: a notice still on its way to the count goes nowhere. */
  let closed = false;

  const room = createNoticeRoom(root, host.view, showNewest);
  const folding = noticeFolding(
    {
      now: () => performance.now(),
      after: (ms, run) => {
        const timer = window.setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    },
    fold,
  );

  /** Takes the notice `number` to the count, once it faded. */
  function fold(number: number): void {
    const { view } = notices.get(number)!;
    leaving.add(number);
    view.dataset.folding = "";
    // None runs where the user asked for less motion, and a tab that leaves the view ends it.
    void Promise.allSettled(view.getAnimations().map(({ finished }) => finished)).then(() => {
      if (closed) {
        return;
      }
      leaving.delete(number);
      delete view.dataset.folding;
      redraw();
    });
  }

  /** The numbers of the notices that show, and of those the count holds. */
  function split(): { shown: number[]; folded: number[] } {
    const folded = folding.folded().filter((number) => !leaving.has(number));
    const shown = [...notices].filter(
      ([number, notice]) => !folded.includes(number) && (notice.kind === "notification" || notice.root === undefined || notice.root === repository),
    );
    return { shown: shown.map(([number]) => number), folded };
  }

  /**
   * Shows the notices as they are now. Each stays in the page as it is unless what it says changed, so nothing is read out again and
   * the focus stays; when the one that held it changed or went, it goes to the same control of the one in its place, or past them.
   */
  function redraw(): void {
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const held = focused !== null && root.contains(focused) ? focused.closest<HTMLElement>(".notice") : null;
    const onCount = focused === count;
    const wasInList = held !== null && list.contains(held);
    const scrolled = focused?.scrollTop ?? 0;
    for (const [number, notice] of notices) {
      if (notice.kind !== "notification") {
        continue;
      }
      const drawnFrom = JSON.stringify([notice.notification, host.describe(notice.notification)]);
      if (drawnFrom !== notice.drawnFrom) {
        const before = notice.view;
        notice.drawnFrom = drawnFrom;
        notice.view = notificationView(number, notice.notification);
        if (before.isConnected) {
          before.replaceWith(notice.view);
          follow(number, notice.view);
        }
      }
    }
    const { shown, folded } = split();
    const views = (numbers: number[]): HTMLElement[] => numbers.map((number) => notices.get(number)!.view);
    const latest = views(shown).at(-1);
    const isNew = latest !== undefined && !latest.isConnected;
    count.hidden = folded.length === 0;
    if (!count.hidden) {
      const said = folded.length === 1 ? t("notificationsCountOne") : t("notificationsCountMany", { count: String(folded.length) });
      if (count.textContent !== said) {
        const words = document.createElement("span");
        words.textContent = said;
        // In a narrow window the number stands for the words, which still name the button.
        count.dataset.count = String(folded.length);
        count.setAttribute("aria-label", said);
        count.replaceChildren(icon("info"), words);
      }
    }
    put(stack, views(shown));
    put(list, views(folded));
    if (folded.length === 0) {
      closeList();
    }
    layOut();
    holdCovered();
    if (isNew && !root.matches(":hover") && held === null) {
      showNewest();
    }
    announce();
    if (held !== null && !(focused!.isConnected && focused!.checkVisibility())) {
      const among = wasInList && open !== null ? folded : shown;
      restoreFocus(focused!, held, among, scrolled);
    } else if (onCount && count.hidden) {
      next()?.focus();
    }
  }

  /** Tells the folding which notices lie under what covers them. */
  function holdCovered(): void {
    for (const [number, { view }] of notices) {
      const box = view.isConnected ? view.getBoundingClientRect() : null;
      const under =
        covering !== null &&
        box !== null &&
        box.left < covering.right &&
        box.right > covering.left &&
        box.top < covering.bottom &&
        box.bottom > covering.top;
      folding.hold(number, "cover", under);
    }
  }

  /** Scrolls the notices, where they scroll, to the last that shows, the newest. */
  function showNewest(): void {
    const newest = [...root.querySelectorAll<HTMLElement>(".notice")].filter((view) => view.getClientRects().length > 0).at(-1);
    if (newest !== undefined) {
      bringIntoView(newest);
    }
  }

  /** Scrolls the notices so that `view` starts at their top, or as near it as their end lets it: whole, or from its start. */
  function bringIntoView(view: HTMLElement): void {
    root.scrollTop += view.getBoundingClientRect().top - root.getBoundingClientRect().top - parseFloat(getComputedStyle(root).paddingTop);
  }

  /** Shows the notices while there is one to show, and gives what they cover the room to scroll clear of them. */
  function layOut(): void {
    stack.hidden = stack.childElementCount === 0;
    root.hidden = stack.hidden && open === null;
    room.fit();
  }

  /** Gives the focus that `focused`, in the notice `held`, had back to the notices `among`, once drawn again, or past them all. */
  function restoreFocus(focused: HTMLElement, held: HTMLElement, among: number[], scrolled: number): void {
    const where = focusOnRedraw(Number(held.dataset.number), among);
    if (where.to === "past") {
      next()?.focus();
      return;
    }
    const drawn = notices.get(where.id)!.view;
    // The one in the same place, where a notice holds several controls alike.
    const same = alike(focused, drawn)[alike(focused, held).indexOf(focused)] ?? alike(focused, drawn)[0];
    (same ?? tabStops(drawn)[0])?.focus({ preventScroll: where.to === "same" });
    if (same !== undefined && where.to === "same") {
      same.scrollTop = scrolled;
    }
  }

  /** Tells the folding what is on the notice `number`, drawn as `view`, now and from now on. */
  function follow(number: number, view: HTMLElement): void {
    folding.hold(number, "pointer", view.matches(":hover"));
    folding.hold(number, "focus", view.contains(document.activeElement));
  }

  /** Reads out the notifications not read out yet, if they can be seen: only the new ones, whatever else is drawn again. */
  function announce(): void {
    if (!seen || toAnnounce.size === 0) {
      return;
    }
    const said = [...toAnnounce].map((number) => {
      const line = document.createElement("p");
      line.textContent = (notices.get(number) as NotificationNotice).view.querySelector(".notice-text")!.textContent;
      return line;
    });
    toAnnounce.clear();
    announcer.replaceChildren(...said);
  }

  /** A notice of `tone` that holds `body`, with a dismiss at its top right that does `dismiss`. */
  function noticeView(number: number, tone: Tone, body: HTMLElement, dismiss: () => void): HTMLElement {
    const view = document.createElement("div");
    view.className = "notice";
    view.dataset.number = String(number);
    view.dataset.tone = tone;
    body.classList.add("notice-body");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.testid = "dismiss-notification";
    iconButton(button, "x", t("dismissNotification"));
    button.addEventListener("click", dismiss);
    view.append(icon(TONE_ICONS[tone]), body, button);
    view.addEventListener("pointerenter", () => folding.hold(number, "pointer", true));
    view.addEventListener("pointerleave", () => folding.hold(number, "pointer", false));
    view.addEventListener("focusin", () => folding.hold(number, "focus", true));
    view.addEventListener("focusout", () => folding.hold(number, "focus", false));
    return view;
  }

  function notificationView(number: number, notification: Notification): HTMLElement {
    const body = document.createElement("div");
    const text = document.createElement("p");
    text.className = "notice-text";
    text.id = `notification-${notification.id}-message`;
    const said = host.describe(notification);
    text.append(...pathNodes(said.text, said.paths));
    body.append(text);
    // What git and a failed hook wrote, the one output of git a notification shows, as a failure explained in place does. git
    // always writes where a checkout took HEAD, the one operation whose hook after its work can fail.
    if (notification.kind.kind === "hookFailed") {
      // A region in the tab order, so the keyboard can scroll output longer than the block.
      const output = document.createElement("pre");
      output.dataset.testid = "notification-hook-output";
      output.tabIndex = 0;
      output.setAttribute("role", "region");
      output.setAttribute("aria-label", t("hookOutput"));
      output.textContent = notification.kind.output;
      body.append(output);
    }
    if (notification.actions.length > 0) {
      body.append(messageActions(...notification.actions.map((action) => host.actionButton(notification, action))));
    }
    const view = noticeView(number, NOTIFICATION_TONES[notification.kind.kind], body, () => host.dismiss(notification));
    view.dataset.testid = "notification";
    view.dataset.id = String(notification.id);
    view.dataset.kind = notification.kind.kind;
    // A group named after its message, not the output under it, so a control inside says which notification it is in.
    view.setAttribute("role", "group");
    view.setAttribute("aria-labelledby", text.id);
    return view;
  }

  /** Takes the notice `number` away. */
  function drop(number: number): void {
    notices.delete(number);
    leaving.delete(number);
    toAnnounce.delete(number);
    folding.removed(number);
  }

  /** Closes the list of those folded. */
  function closeList(): void {
    if (open === null) {
      return;
    }
    open.abort();
    open = null;
    list.hidden = true;
    count.setAttribute("aria-expanded", "false");
  }

  /** Opens the list of those folded, with the focus on it: its first control can undo something. */
  function openList(): void {
    const watching = new AbortController();
    open = watching;
    list.hidden = false;
    count.setAttribute("aria-expanded", "true");
    redraw();
    showNewest();
    list.focus({ preventScroll: true });
    document.addEventListener(
      "pointerdown",
      ({ target }) => {
        // A dialog one of its actions opened is part of it, and so are the notices above it, which closing it would move.
        if (isModalOpen() || (target instanceof Node && (root.contains(target) || count.contains(target)))) {
          return;
        }
        const held = root.contains(document.activeElement);
        closeList();
        layOut();
        // What the user pressed takes the focus, if it can; otherwise it goes back to the count.
        setTimeout(() => {
          const focused = document.activeElement;
          if (held && (focused === null || focused === document.body || list.contains(focused))) {
            count.focus({ preventScroll: true });
          }
        });
      },
      { capture: true, signal: watching.signal },
    );
    document.addEventListener("keydown", pressedEscape, { capture: true, signal: watching.signal });
  }

  /** Escape closes the list wherever the focus is, but for what opens over it, as the Branch selector, which takes its own. */
  function pressedEscape(event: KeyboardEvent): void {
    const over = covering !== null || (event.target instanceof Element && event.target.closest(".context-menu, .floating-list") !== null);
    if (event.key !== "Escape" || event.isComposing || over || isModalOpen()) {
      return;
    }
    // Taken here: nothing under the list, as the diff or a file history, is left.
    event.preventDefault();
    event.stopPropagation();
    closeList();
    layOut();
    count.focus();
  }

  count.addEventListener("click", () => {
    if (open === null) {
      openList();
    } else {
      closeList();
      layOut();
      // WebKit does not focus a button it clicks.
      count.focus();
    }
  });

  function next(): HTMLElement | null {
    return (root.hidden ? undefined : tabStops(root)[0]) ?? host.past();
  }

  function buttons(id: number): HTMLButtonElement[] {
    const number = numbers.get(id);
    return number === undefined ? [] : [...notices.get(number)!.view.querySelectorAll<HTMLButtonElement>('[data-testid="notification-action"]')];
  }

  function clear(matches: (action: string) => boolean): void {
    let cleared = false;
    for (const [number, notice] of notices) {
      if (notice.kind === "failure" && matches(notice.action)) {
        drop(number);
        cleared = true;
      }
    }
    if (cleared) {
      redraw();
    }
  }

  return {
    notify(notification) {
      const number = numbers.get(notification.id);
      if (number === undefined) {
        came += 1;
        numbers.set(notification.id, came);
        notices.set(came, { kind: "notification", notification, drawnFrom: "", view: document.createElement("div") });
        toAnnounce.add(came);
        folding.raised(came, NOTIFICATION_TONES[notification.kind.kind] === "info");
      } else {
        (notices.get(number) as NotificationNotice).notification = notification;
        folding.changed(number);
      }
      redraw();
    },
    remove(id) {
      const number = numbers.get(id);
      if (number === undefined) {
        return;
      }
      numbers.delete(id);
      drop(number);
      for (const [failed, notice] of notices) {
        if (notice.kind === "failure" && notice.action === actionsOf(id)) {
          drop(failed);
        }
      }
      redraw();
    },
    fail(action, { error, title, root: about, retry, offer }) {
      clear((failed) => failed === action);
      came += 1;
      const number = came;
      const body = document.createElement("div");
      const view = noticeView(number, "error", body, () => {
        drop(number);
        redraw();
      });
      view.dataset.testid = "action-messages";
      view.setAttribute("role", "alert");
      notices.set(number, { kind: "failure", action, root: about, view });
      redraw();
      // Read out as it goes into a notice already in the page.
      if (title !== undefined) {
        const named = document.createElement("p");
        named.className = "notice-title";
        named.textContent = title;
        body.append(named);
      }
      body.append(errorContent(error, retry, offer));
      room.fit();
      // Over the list, when the action was taken from it.
      bringIntoView(view);
      // Once what the failure offered is done it says so, and is a failure no more.
      new MutationObserver((_, watching) => {
        if (body.querySelector(".failure") === null) {
          watching.disconnect();
          view.dataset.tone = "info";
          view.querySelector(".icon")!.replaceWith(icon(TONE_ICONS.info));
        }
      }).observe(body, { childList: true, subtree: true });
    },
    clear: (matches) => clear(typeof matches === "string" ? (action) => action === matches : matches),
    draw(inView) {
      repository = inView;
      redraw();
    },
    inSight(now) {
      seen = now;
      if (now) {
        // The pointer can have gone, or come, without a word while the notices were out of view.
        notices.forEach(({ view }, number) => follow(number, view));
        room.fit();
      }
      folding.inSight(now);
      announce();
    },
    cover(box) {
      covering = box;
      holdCovered();
    },
    buttons,
    busy(id, running) {
      buttons(id).forEach((button) => (button.disabled = running));
      const number = numbers.get(id);
      if (number !== undefined) {
        folding.hold(number, "action", running);
      }
    },
    next,
    close() {
      closed = true;
      closeList();
      folding.stop();
      room.stop();
    },
  };
}

/** Puts `views` in `parent`, in their order, and takes out what else it holds. Those there already are not moved, which would lose the focus. */
function put(parent: HTMLElement, views: HTMLElement[]): void {
  for (const child of [...parent.children]) {
    if (!views.includes(child as HTMLElement)) {
      child.remove();
    }
  }
  views.forEach((view, index) => {
    if (parent.children[index] !== view) {
      parent.insertBefore(view, parent.children[index] ?? null);
    }
  });
}

/** The controls in `within` alike to `control`: the same test id, and the same action for an action of a notification. */
function alike(control: HTMLElement, within: HTMLElement): HTMLElement[] {
  return [...within.querySelectorAll<HTMLElement>(`[data-testid="${control.dataset.testid}"]`)].filter(
    (found) => found.dataset.action === control.dataset.action,
  );
}
