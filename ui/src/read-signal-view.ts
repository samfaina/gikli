// Draws the signal of the reads of a list, as `read-signal.ts` decides it: the band over the top edge of the list, the sign at
// its foot, the words in the middle of a card with no commits, the grey of the commits of before, and what a screen reader is
// told. The band, the sign and the live region go into an anchor of no height where the band goes, in a card that is the
// containing block of the sign; none of them takes room from the layout (The Room That Is There Rule, DESIGN.md).

import { tokenMs } from "./dom";
import { icon, type IconName } from "./icons";
import {
  createReadSignal,
  type Asked,
  type MiddleWords,
  type ReadSignal,
  type ReadWords,
  type Sentence,
  type ShownSignal,
  type Ticket,
} from "./read-signal";
import { t } from "./strings";

/** The reads of a list, told as they start and end as {@link ReadSignal} takes them, at the time of now, and drawn at once. */
export interface ReadSignalView {
  preparing(asked: Asked): Ticket;
  reading(asked: Asked): Ticket;
  searching(ticket: Ticket): void;
  ended(ticket: Ticket, shown: string | null): void;
  failed(ticket: Ticket): void;
  dropped(ticket: Ticket): void;
  clear(): void;
}

/** What the signal draws on besides its anchor. */
export interface ReadSignalRoom {
  /** Where the band goes: over the top edge of the list. */
  anchor: HTMLElement;
  /** The list of the commits, which is busy while a read of it is under way. */
  list: HTMLElement;
  /** Puts `words` in the middle of the card, which has no commits, or takes them away with null. */
  showMiddle(words: Node | null): void;
}

export function createReadSignalView({ anchor, list, showMiddle }: ReadSignalRoom): ReadSignalView {
  // The waits of the tokens, asked for at the first read: the style of the page may not be in yet as the view is made.
  let logic: ReadSignal | null = null;
  const signal = (): ReadSignal =>
    (logic ??= createReadSignal({ reveal: tokenMs("--delay-progress-reveal"), hold: tokenMs("--duration-progress-min") }));

  const band = document.createElement("progress");
  band.className = "read-band";
  band.dataset.testid = "read-band";
  band.max = 100;
  band.hidden = true;
  band.setAttribute("aria-hidden", "true");
  const place = document.createElement("div");
  place.className = "read-sign-place";
  place.setAttribute("aria-hidden", "true");
  const sign = document.createElement("div");
  sign.className = "read-sign";
  sign.dataset.testid = "read-sign";
  sign.hidden = true;
  place.append(sign);
  const announcer = document.createElement("div");
  announcer.className = "visually-hidden";
  announcer.dataset.testid = "read-said";
  announcer.setAttribute("role", "status");
  anchor.append(band, place, announcer);

  /** What is drawn, so that only what changes is drawn again: a sign drawn anew would start its spinner over. */
  let drawnSign = "";
  let drawnMiddle: MiddleWords | null = null;
  let drawnSaid = "";
  let timer: number | undefined;

  function draw(shown: ShownSignal): void {
    if (shown.busy) {
      list.setAttribute("aria-busy", "true");
    } else {
      list.removeAttribute("aria-busy");
    }
    list.toggleAttribute("data-old", shown.old);
    band.hidden = shown.band === null;
    // With no value a progress bar is indeterminate, and its band runs.
    if (shown.band === "full") {
      band.value = band.max;
    } else {
      band.removeAttribute("value");
    }
    const signKey = shown.sign === null ? "" : JSON.stringify(shown.sign);
    if (signKey !== drawnSign) {
      drawnSign = signKey;
      sign.hidden = shown.sign === null;
      if (shown.sign !== null) {
        sign.replaceChildren(...signNodes(shown.sign));
      }
    }
    if (shown.middle !== drawnMiddle) {
      drawnMiddle = shown.middle;
      showMiddle(shown.middle === null ? null : middleNode(shown.middle));
    }
    const said = shown.said === null ? "" : sentenceText(shown.said);
    if (said !== drawnSaid) {
      drawnSaid = said;
      announcer.textContent = said;
    }
  }

  /** Draws what the signal shows now, and again as it changes by itself. */
  function render(): void {
    window.clearTimeout(timer);
    const shown = signal().at(performance.now());
    draw(shown);
    if (shown.nextChange !== null) {
      // A timer may fire a little early, which the next one makes up for.
      timer = window.setTimeout(render, shown.nextChange);
    }
  }

  function told<Result>(tell: (read: ReadSignal, now: number) => Result): Result {
    const result = tell(signal(), performance.now());
    render();
    return result;
  }

  return {
    preparing: (asked) => told((read, now) => read.preparing(asked, now)),
    reading: (asked) => told((read, now) => read.reading(asked, now)),
    searching: (ticket) => told((read) => read.searching(ticket)),
    ended: (ticket, shown) => told((read, now) => read.ended(ticket, shown, now)),
    failed: (ticket) => told((read, now) => read.failed(ticket, now)),
    dropped: (ticket) => told((read, now) => read.dropped(ticket, now)),
    clear: () => told((read) => read.clear()),
  };
}

/** A part of the words of the sign, as one of its nodes. */
function part(className: string, text: string): HTMLElement {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

/** What says what is read, with the search or the branch, which is cut where the sign has no room, apart from the words around. */
function wordParts(words: ReadWords): { before: string; name: string; after: string } {
  if (words.kind === "log" || words.kind === "history") {
    return { before: t(words.kind === "log" ? "logReading" : "fileHistoryReading"), name: "", after: "" };
  }
  const name = words.kind === "search" ? words.search : words.branch;
  const [before = "", after = ""] =
    words.kind === "search" ? t("logSearchingFor").split("{search}") : t("logReadingBranch").split("{branch}");
  return { before, name, after };
}

/** What the sign holds: a spinner and what is read, and that the commits are from before, or a check and that they are up to date. */
function signNodes(shown: NonNullable<ShownSignal["sign"]>): Node[] {
  const mark = (name: IconName): SVGElement => {
    const drawn = icon(name);
    drawn.classList.add("read-sign-mark");
    return drawn;
  };
  if (shown === "upToDate") {
    return [mark("check"), part("read-sign-part", t("readUpToDate"))];
  }
  const { before, name, after } = wordParts(shown.words);
  const words = document.createElement("span");
  words.className = "read-sign-words";
  words.append(
    part("read-sign-part", before),
    ...(name === "" ? [] : [part("read-sign-name", name), part("read-sign-part", after)]),
  );
  const spinner = mark("loader-circle");
  spinner.classList.add("read-sign-spinner");
  return [spinner, words, ...(shown.old ? [part("read-sign-old", t("readCommitsOld"))] : [])];
}

function middleText(middle: MiddleWords): string {
  return t(middle === "log" ? "logReading" : middle === "history" ? "fileHistoryReading" : "logNoMatchYet");
}

/** The words in the middle of a card with no commits. The live region says them, so the card they go in is told nothing. */
function middleNode(middle: MiddleWords): HTMLElement {
  const words = document.createElement("p");
  words.className = "read-words";
  words.dataset.testid = "read-words";
  words.setAttribute("aria-hidden", "true");
  words.textContent = middleText(middle);
  return words;
}

function sentenceText(sentence: Sentence): string {
  if (sentence === "upToDate") {
    return t("readUpToDate");
  }
  if (typeof sentence === "string") {
    return middleText(sentence);
  }
  const { before, name, after } = wordParts(sentence.words);
  const words = `${before}${name}${after}`;
  return sentence.old ? `${words} ${t("readCommitsOld")}` : words;
}
