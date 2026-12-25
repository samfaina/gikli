// The room the notices leave to what they cover. They show over the bottom left of the view in view and take no room in the
// layout, so what scrolls under them scrolls further while they show, by as much as they cover: its last row can be taken clear of
// them. Nothing moves for it: the room is past the end of what scrolls, and once the notices go it stays for as long as the user is
// scrolled into it.

/** What scrolls in a view and can be under the notices. Where one does not scroll, as in a narrow window, the whole view does. */
const SCROLLERS = [
  ".changes-column",
  ".log-branches-list",
  ".log-list",
  ".log-side",
  ".log-changes-content",
  ".file-history-list",
  ".stashes-list",
  ".stashes-files",
  ".diff-content .cm-mergeView",
  ".file-history-preview .cm-scroller",
  ".stashes-preview .cm-scroller",
].join(", ");

/** Whose notices the room of the window's body is for: every tab shows its views in it, one at a time. */
let bodyFor: HTMLElement | null = null;

export interface NoticeRoom {
  /** The notices changed, or the view under them did: gives each scroller the room it needs now. */
  fit(): void;
  /** Takes back all the room, as when the tab closes. */
  stop(): void;
}

/**
 * Keeps the room under `notices`, whose children are what shows, in the view in view, which `view` finds. Calls `scrolls` when the
 * notices start to scroll, as in a window made smaller.
 */
export function createNoticeRoom(notices: HTMLElement, view: () => HTMLElement, scrolls: () => void): NoticeRoom {
  /** The body of the window, which scrolls as a whole where the window is too small for the view. */
  const body = (): HTMLElement => view().closest<HTMLElement>(".window-body")!;
  /** The scrollers with room now: how much, how much of it they need, how far each was scrolled when it got it, and its size then. */
  const given = new Map<HTMLElement, { room: number; needed: number; at: number; size: string }>();
  let asked = 0;
  /** Whether the tab of the notices is in view, with its foot, where they are. */
  const inView = (): boolean => notices.parentElement!.closest("[hidden]") === null;

  /** Where the notices start, in the window, or null while none shows. */
  function top(): number | null {
    const shown = [...notices.children].filter((child) => child.getClientRects().length > 0);
    if (shown.length === 0) {
      return null;
    }
    // The first can be scrolled out of the stack, which then starts at its edge.
    const inside = notices.getBoundingClientRect().top + parseFloat(getComputedStyle(notices).paddingTop);
    return Math.max(inside, Math.min(...shown.map((child) => child.getBoundingClientRect().top)));
  }

  /** The room `scroller` has now, whichever tab gave it. */
  const written = (scroller: HTMLElement): number => parseFloat(scroller.style.getPropertyValue("--notice-room")) || 0;

  function write(scroller: HTMLElement, room: number): void {
    if (scroller === body()) {
      bodyFor = room > 0 ? notices : null;
    }
    scroller.classList.toggle("under-notices", room > 0);
    if (room > 0) {
      scroller.style.setProperty("--notice-room", `${room}px`);
    } else {
      scroller.style.removeProperty("--notice-room");
    }
  }

  /**
   * Gives `scroller` the room `needed`, or as much of the room it had as it is scrolled into, so that what it shows stays put. Once
   * its size changed what it shows moves anyway, and it may no longer be what scrolls, as the whole view in a window made larger:
   * it keeps no more than it needs then.
   */
  function give(scroller: HTMLElement, needed: number): void {
    const had = given.get(scroller);
    const before = had?.room ?? 0;
    // With its scrollbar, which the room can bring.
    const size = `${scroller.offsetWidth} ${scroller.offsetHeight}`;
    if (before === needed) {
      if (had !== undefined) {
        had.size = size;
      }
      return;
    }
    const at = scroller.scrollTop;
    let room = needed;
    write(scroller, room);
    // Shorter now than how far it is scrolled, it would jump. The padding at its end can hide a few pixels of the first try.
    const stays = inView() && (had === undefined || had.size === size);
    for (let tries = 0; stays && tries < 3 && at - scroller.scrollTop >= 1; tries += 1) {
      room += at - scroller.scrollTop;
      write(scroller, room);
      scroller.scrollTop = at;
    }
    if (room > 0) {
      given.set(scroller, { room, needed, at, size });
    } else {
      given.delete(scroller);
    }
  }

  /** The room each scroller under the notices needs. */
  function needs(): Map<HTMLElement, number> {
    const found = new Map<HTMLElement, number>();
    const start = top();
    if (start === null) {
      return found;
    }
    const whole = body();
    const across = notices.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(notices).rowGap) || 0;
    const covers = (rect: DOMRect): boolean => rect.width > 0 && rect.left < across.right && rect.right > across.left && rect.bottom > start;
    /** By how much the notices cover `scroller`, with the gap that parts them from what it shows. */
    const covered = (scroller: HTMLElement): number => Math.ceil(scroller.getBoundingClientRect().bottom - start + gap);
    /** Whether what `scroller` holds, scrolled to its top, reaches under the notices. */
    const reaches = (scroller: HTMLElement): boolean =>
      [...scroller.children].some((child) => child.getBoundingClientRect().bottom + scroller.scrollTop > start);
    let wholeScrolls = whole.scrollHeight - written(whole) > whole.clientHeight + 1;
    for (const scroller of view().querySelectorAll<HTMLElement>(SCROLLERS)) {
      // One with nothing to list only says so.
      if (!covers(scroller.getBoundingClientRect()) || scroller.querySelector(".empty-state-full") !== null) {
        continue;
      }
      if (/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
        if (reaches(scroller)) {
          found.set(scroller, covered(scroller));
        }
      } else {
        wholeScrolls = true;
      }
    }
    // Scrolled to its end, the whole view takes all it holds clear of the notices.
    return wholeScrolls ? new Map([[whole, covered(whole)]]) : found;
  }

  function fit(): void {
    // How high they can be hangs on the height of the view, which their place in the foot does not know.
    notices.style.setProperty("--notices-view", `${body().clientHeight}px`);
    const scrolled = notices.hasAttribute("data-scrolls");
    if (notices.toggleAttribute("data-scrolls", notices.scrollHeight > notices.clientHeight) && !scrolled) {
      scrolls();
    }
    if (bodyFor !== notices) {
      // Another tab, in view now, gave the body its own room.
      given.delete(body());
    }
    const needed = needs();
    for (const scroller of [...given.keys()]) {
      if (!scroller.isConnected) {
        given.delete(scroller);
      } else if (!needed.has(scroller)) {
        give(scroller, 0);
      }
    }
    needed.forEach((room, scroller) => give(scroller, room));
  }

  /** Fits the room once, before the next frame, however much changed until then. */
  function fitSoon(): void {
    if (asked === 0) {
      asked = requestAnimationFrame(() => {
        asked = 0;
        fit();
      });
    }
  }

  /** What the view shows changes, as when another screen opens in it or a list is read again: only matters while there is room. */
  const changes = new MutationObserver(() => {
    if (given.size > 0 || !notices.hidden) {
      fitSoon();
    }
  });
  const sizes = new ResizeObserver(fitSoon);
  /** Room kept only because the user is scrolled into it goes as they scroll out. */
  const scrolled = ({ target }: Event): void => {
    const room = target instanceof HTMLElement ? given.get(target) : undefined;
    if (room !== undefined && room.room > room.needed && room.at !== (target as HTMLElement).scrollTop) {
      fitSoon();
    }
  };
  document.addEventListener("scroll", scrolled, { capture: true, passive: true });
  sizes.observe(notices);
  let watched: HTMLElement | null = null;

  return {
    fit() {
      // Known only once the views are in the page.
      if (watched === null) {
        watched = body();
        sizes.observe(watched);
        changes.observe(watched, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });
      }
      fit();
    },
    stop() {
      cancelAnimationFrame(asked);
      changes.disconnect();
      sizes.disconnect();
      document.removeEventListener("scroll", scrolled, { capture: true });
      for (const scroller of given.keys()) {
        write(scroller, 0);
      }
      given.clear();
    },
  };
}
