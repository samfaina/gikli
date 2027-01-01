/*
 * The tooltip: what an element's title says, drawn in the UI's own style instead of the system's, after the
 * pointer rests on the element or the keyboard focuses it.
 *
 * Elements keep saying their tooltip with the title attribute, so it stays their accessible description. While
 * the pointer is on one, its title moves aside so the system's own tooltip does not show over this one, and it
 * comes back when the pointer leaves.
 *
 * What shows is drawn for the eye and hidden from assistive technology, which gets the title whole: its parts told
 * apart (tooltip-parts.ts), or, for an element that gives its tooltip content to draw, a card.
 */

import { pathNodes } from "./dom";
import { icon, STATUS_SIGNS } from "./icons";
import { placeList } from "./list-place";
import { PATH_PREFIX, pathsIn } from "./path-wrap";
import { t } from "./strings";
import { TooltipDelay } from "./tooltip-delay";
import { linesShown } from "./tooltip-lines";
import { tooltipParts, type Carried, type Line, type Run, type Subject } from "./tooltip-parts";
import { placeTooltip, type Around } from "./tooltip-place";

/** An element with a title: an HTML one, or a part of a drawing, as a merge in the graph of the Log. */
type Titled = HTMLElement | SVGElement;

/**
 * Draws the content of a card into `card`. `fits` says whether what it has drawn has room below its element or above it, for
 * one to draw less where it does not.
 */
export type DrawCard = (card: HTMLElement, fits: () => boolean) => void;

/** The elements whose tooltip is a card, each with what draws it. */
const cards = new WeakMap<Element, DrawCard>();

let tooltip: HTMLDivElement | null = null;
/** The element the tooltip is for, or will be once the delay ends. */
let owner: Titled | null = null;
/** Whether the pointer, rather than the keyboard focus, brought the owner's tooltip. */
let byPointer = false;
/** The owner's title while it is moved aside. */
let movedTitle: string | null = null;
let timer: number | undefined;
const delay = new TooltipDelay();
/** The last Escape that hid a tooltip on screen. */
let hidingEscape: KeyboardEvent | null = null;
/** Whether Tab was the last key or pointer button pressed, so that a focus that comes now is one it brought. */
let tabbed = false;

/**
 * Shows the title of an element as a tooltip, on every element of the page, now and later. The keyboard focus brings it, only the
 * focus Tab brings for an element with `data-tooltip-focus="tab"`, as an editor the app moves the focus into.
 */
export function installTooltips(): void {
  // WebKitGTK reports Shift+Tab with "Unidentified" as its key, so it is known by its code.
  document.addEventListener("keydown", (event) => (tabbed = event.key === "Tab" || event.code === "Tab"), true);
  document.addEventListener("pointerdown", () => (tabbed = false), true);
  document.addEventListener("pointerover", (event) => {
    const target = titled(event.target);
    // Moving between the parts of the owner, such as its icon and its label, keeps its tooltip, unless the part has a title of
    // its own, as a folded row in a side of a diff.
    if (owner !== null && event.target instanceof Node && owner.contains(event.target)) {
      if (target === null || target === owner || !owner.contains(target)) {
        return;
      }
    }
    release();
    if (target !== null) {
      schedule(target, true);
    }
  });
  document.addEventListener("pointerout", (event) => {
    if (owner !== null && !(event.relatedTarget instanceof Node && owner.contains(event.relatedTarget))) {
      release();
    }
  });
  document.addEventListener("focusin", (event) => {
    const target = titled(event.target);
    if (target?.dataset.tooltipFocus === "tab" && !tabbed) {
      return;
    }
    // `data-keyboard-focus` marks a focus the keyboard moved where WebKit does not count it as :focus-visible (see navigation-bar.ts).
    if (target !== null && target === event.target && target.matches(":focus-visible, [data-keyboard-focus]")) {
      release();
      schedule(target, false);
    }
  });
  document.addEventListener("focusout", (event) => {
    // The focus leaving an element does not take away the tooltip the pointer brought.
    if (!byPointer) {
      release();
      // Only a move to another element with a tooltip, as Tab along a toolbar, brings that one at once.
      if (titled(event.relatedTarget) === null) {
        delay.dismissed();
      }
    }
  });
  // A click or a scroll takes the tooltip away; the title stays aside while the pointer is still on its element.
  document.addEventListener("pointerdown", () => dismissTooltip(), true);
  document.addEventListener("scroll", () => dismissTooltip(), true);
  document.addEventListener("keydown", (event) => {
    // The tooltip of an editor covers lines of it, so it goes as soon as the user works in it. An Escape is left to what is below,
    // which notes that it hid one.
    if (event.key !== "Escape" && owner !== null && event.target === owner && owner.dataset.tooltipFocus === "tab") {
      dismissTooltip();
    }
    if (event.key === "Escape") {
      // A hidden tooltip has no box, and neither has one left in a dialog that closed.
      if (tooltip !== null && tooltip.getClientRects().length > 0) {
        hidingEscape = event;
      }
      dismissTooltip();
    }
  });
}

/** Gives `element`, which has a title, a card drawn by `draw` as its tooltip. It holds nothing to click. */
export function giveCard(element: Titled, draw: DrawCard): void {
  cards.set(element, draw);
}

/**
 * Whether `event` hid a tooltip on screen, for what would take the same Escape to do more, as leaving a view. The event is not
 * marked as handled, so a modal dialog still closes on it.
 */
export function hidTooltip(event: KeyboardEvent): boolean {
  return event === hidingEscape;
}

/** The element `target` is in that has a title, if any. */
function titled(target: EventTarget | null): Titled | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const found = target.closest<Titled>("[title]");
  // The attribute, as a part of a drawing has no `title` of its own.
  return found !== null && found.getAttribute("title") !== "" ? found : null;
}

/** Shows the tooltip of `element` after the delay; `pointer` moves its title aside at once, before the system shows its own. */
function schedule(element: Titled, pointer: boolean): void {
  owner = element;
  byPointer = pointer;
  if (pointer) {
    movedTitle = element.getAttribute("title");
    // Inside an element with a title, an empty one keeps the system from showing that one instead.
    if (element.parentElement?.closest("[title]")) {
      element.setAttribute("title", "");
    } else {
      element.removeAttribute("title");
    }
  }
  timer = window.setTimeout(() => show(element), delay.before(performance.now()));
}

function show(element: Titled): void {
  // An element that no longer shows, as a button of a modal dialog that closed during the delay, has nowhere to anchor it.
  // Nor does a select with its list open show one, which would cover the list.
  if (!element.isConnected || element.getClientRects().length === 0 || element.matches('.select[aria-expanded="true"], .select-icon[aria-expanded="true"]')) {
    return;
  }
  const text = movedTitle ?? element.getAttribute("title") ?? "";
  const draw = cards.get(element);
  // One that would only say again what its element already says whole stays away.
  if (draw === undefined && saysItWhole(element, text)) {
    hide();
    return;
  }
  const shown = tooltip ?? made();
  // A modal dialog is drawn over the whole page, so the tooltip of an element in one goes in the dialog, or it would be under it.
  const layer = element.closest("dialog[open]") ?? document.body;
  if (shown.parentElement !== layer) {
    layer.append(shown);
  }
  shown.className = draw === undefined ? "tooltip" : "tooltip tooltip-card tooltip-lines";
  // Measured where it has the whole window's width, so its size does not depend on where the last one was.
  shown.style.left = "0";
  shown.style.top = "0";
  shown.style.width = "";
  shown.hidden = false;
  if (!element.hasAttribute("aria-describedby")) {
    element.setAttribute("aria-describedby", shown.id);
  }
  delay.showed();
  const gap = parseFloat(getComputedStyle(shown).getPropertyValue("--space-3"));
  // An element may name another to have its tooltip at, as an editor taller than the window names the label over it.
  const anchorId = element.dataset.tooltipAnchor;
  const anchor = ((anchorId === undefined ? null : document.getElementById(anchorId)) ?? element).getBoundingClientRect();
  const description = document.createElement("span");
  description.className = "visually-hidden tooltip-text";
  description.textContent = text;
  const content = document.createElement("div");
  content.setAttribute("aria-hidden", "true");
  shown.replaceChildren(description, content);
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  // The most room a box that keeps clear of the anchor has, on the side that has more.
  const room = placeList(anchor, { width: 0, height: Infinity }, viewport, gap, true).maxHeight;
  if (draw === undefined) {
    drawParts(shown, content, element, text, room);
  } else {
    content.className = "tooltip-card-content";
    draw(content, () => shown.getBoundingClientRect().height <= room);
  }
  const size = shown.getBoundingClientRect();
  const place = placeTooltip(anchor, size, viewport, gap, around(element));
  // On whole pixels, where its hairline draws as one.
  shown.style.top = `${Math.round(place.top)}px`;
  shown.style.left = `${Math.round(place.left)}px`;
}

/** What the tooltip of `element` keeps clear of besides the element, if anything. */
function around(element: Titled): Around | undefined {
  const side = element.dataset.tooltipSide;
  if (side === "left" || side === "right") {
    // The whole of a menu, over a list of its own that it may hold.
    const container = element.closest(".context-menu, .floating-list") ?? element.closest(".recent-projects, .navigation-group, .capsule");
    return { side, container: (container ?? element).getBoundingClientRect() };
  }
  // Under its whole group, so that it hides none of the other options of Pull.
  const group = element.closest(".pull-options");
  return group === null ? undefined : { under: group.getBoundingClientRect() };
}

/** Whether all of `text` is on screen in `element` itself. */
function saysItWhole(element: Titled, text: string): boolean {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  // Without regard to case, which a style may change.
  const written = (value: string): string => value.replace(/\s+/g, " ").trim().toLowerCase();
  if (written(element.innerText) !== written(text)) {
    return false;
  }
  const clips = (box: Element): boolean => getComputedStyle(box).overflow !== "visible";
  // A box of its own that cuts what it holds, as one that ends it in an ellipsis or after some lines.
  const cuts = [element, ...element.querySelectorAll<HTMLElement>("*")].some(
    (box) => box.clientWidth > 0 && clips(box) && (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight + 1),
  );
  if (cuts) {
    return false;
  }
  const range = document.createRange();
  range.selectNodeContents(element);
  const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
  const boxes = [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
  for (let box: Element | null = element; box !== null && box !== document.documentElement; box = box.parentElement) {
    if (box.clientWidth > 0 && clips(box)) {
      const { left, top } = box.getBoundingClientRect();
      const inner = { left: left + box.clientLeft, top: top + box.clientTop };
      boxes.push({ ...inner, right: inner.left + box.clientWidth, bottom: inner.top + box.clientHeight });
    }
  }
  // Within a pixel, and two up and down, where a font reaches over its line.
  return rects.every((rect) =>
    boxes.every((box) => rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.top >= box.top - 2 && rect.bottom <= box.bottom + 2),
  );
}

/** The elements whose title is what the user wrote, where a word with a separator is no path. */
const WRITTEN = ".log-subject, .stashes-row, .stash-title, .changelist-comment, .changelist-description, .change-group-name";
/** The options of a list that are no paths, which hold what the user wrote too, as the earlier commit messages. */
const OPTION = ".floating-list-option:not([data-tooltip-path])";

/** What `element` carries that tells the parts of its tooltip apart. */
function carriedBy(element: Titled): Carried {
  const isPath = element.matches(".change-path");
  const holder = element.closest<HTMLElement>("[data-path], [data-root], [data-folder]")?.dataset;
  const held = holder?.path ?? holder?.root ?? holder?.folder;
  return {
    shortcut: element.hasAttribute("aria-keyshortcuts"),
    pressed: element.getAttribute("aria-pressed") === "true",
    status: isPath ? ((element.closest<HTMLElement>("[data-status]")?.dataset.status as Carried["status"] | undefined) ?? null) : null,
    // What shows a path that no row around it says, as the title of a diff, says it itself.
    path: element.dataset.tooltipPath ?? held ?? null,
    named: element.dataset.tooltipNamed ?? null,
    written: element.matches(`${WRITTEN}, ${OPTION}`),
  };
}

/** Draws in `content` the parts of `text`, the title of `element`, where `room` px are free under or over it. */
function drawParts(shown: HTMLElement, content: HTMLElement, element: Titled, text: string, room: number): void {
  content.className = "tooltip-content";
  const parts = tooltipParts(text, carriedBy(element));
  if (parts.form === "subject") {
    drawSubject(content, parts.subject);
    fit(shown, content);
  } else {
    const body = drawLines(content, parts.lines);
    fit(shown, content);
    if (parts.form === "lone-path" && lineCount(body) > 1) {
      // A path alone that does not fit on one line.
      shown.classList.remove("tooltip-lines");
      content.replaceChildren();
      drawSubject(content, parts.subject);
      fit(shown, content);
    } else {
      cut(shown, content, body, room);
    }
  }
  narrow(shown, content);
}

function block(className: string, ...children: (Node | string)[]): HTMLDivElement {
  const made = document.createElement("div");
  made.className = className;
  made.append(...children);
  return made;
}

function span(className: string, ...children: (Node | string)[]): HTMLSpanElement {
  const made = document.createElement("span");
  made.className = className;
  made.append(...children);
  return made;
}

function drawLines(content: HTMLElement, lines: Line[]): HTMLElement {
  const body = block("tooltip-body", ...lines.map((line) => block(line.muted ? "tooltip-line tooltip-muted" : "tooltip-line", ...line.runs.flatMap(runNodes))));
  content.append(body);
  return body;
}

function runNodes(run: Run): Node[] {
  switch (run.kind) {
    case "text":
      // A word with a separator that is drawn as it is written, as one the user wrote, still breaks only after it.
      return pathNodes(run.text, pathsIn(run.text));
    case "chip":
      return [span("tooltip-chip", run.text)];
    case "on":
      return [span("tooltip-on", run.text)];
    case "path": {
      // A path breaks only after a separator, but for a drive or what else starts it, which stays with the name.
      const gap = PATH_PREFIX.test(run.folders) ? [] : [document.createElement("wbr")];
      return [span("tooltip-folders", ...pathNodes(run.folders)), ...gap, span("tooltip-name", run.name)];
    }
  }
}

function drawSubject(content: HTMLElement, { name, folders, file, lines }: Subject): void {
  content.append(block("tooltip-title", span("tooltip-name", name)));
  if (folders !== "") {
    content.append(block("tooltip-muted", ...pathNodes(folders)));
  }
  const said = block("tooltip-said", ...lines.map((line) => block("tooltip-line", line)));
  if (file !== null) {
    said.dataset.status = file.status;
    const sign = span("change-sign", icon(STATUS_SIGNS[file.status]));
    const detail = file.detail === null ? [] : [" ", span("tooltip-muted", ...pathNodes(file.detail, pathsIn(file.detail)))];
    said.append(sign, span("tooltip-status", file.word, ...detail));
  }
  if (said.hasChildNodes()) {
    content.append(said);
  }
}

/** The height of a line of the tooltip, in Small. */
function lineHeight(of: HTMLElement): number {
  return parseFloat(getComputedStyle(of).lineHeight);
}

function lineCount(body: HTMLElement): number {
  return Math.round(body.offsetHeight / lineHeight(body));
}

/**
 * Lets each name longer than the line break at its hyphens, and gives a tooltip of several lines the room and the corners of
 * one.
 */
function fit(shown: HTMLElement, content: HTMLElement): void {
  const breakLongNames = (): void => {
    for (const name of content.querySelectorAll<HTMLElement>(".tooltip-name")) {
      if (name.getBoundingClientRect().width > content.clientWidth) {
        name.classList.add("tooltip-breaks");
      }
    }
  };
  breakLongNames();
  if (content.offsetHeight > lineHeight(content) * 1.5) {
    shown.classList.add("tooltip-lines");
    // Its wider padding leaves less for a name.
    breakLongNames();
  }
}

/** Shows the first lines of a text too long to show whole, and says under them how many are left out. */
function cut(shown: HTMLElement, content: HTMLElement, body: HTMLElement, room: number): void {
  const line = lineHeight(body);
  const frame = shown.offsetHeight - body.offsetHeight;
  const { shown: count, left } = linesShown(lineCount(body), Math.floor((room - frame) / line));
  if (left === 0) {
    return;
  }
  body.style.maxHeight = `${count * line}px`;
  const more = left === 1 ? t("tooltipMoreLineOne") : t("tooltipMoreLineMany", { count: String(left) });
  content.append(block("tooltip-more tooltip-muted", more));
}

/** Makes a tooltip whose text wrapped no wider than its widest line, so that it leaves no empty space at its right. */
function narrow(shown: HTMLElement, content: HTMLElement): void {
  const { left } = content.getBoundingClientRect();
  const body = content.querySelector(".tooltip-body");
  const foot = body?.getBoundingClientRect().bottom ?? Infinity;
  const range = document.createRange();
  const texts = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const rects: DOMRect[] = [];
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    range.selectNodeContents(node);
    // The lines cut away take no room.
    const cutAway = body?.contains(node) === true;
    rects.push(...[...range.getClientRects()].filter((rect) => !cutAway || rect.top < foot - 1));
  }
  // What draws beyond its text.
  rects.push(...[...content.querySelectorAll(".tooltip-chip, .change-sign")].map((box) => box.getBoundingClientRect()));
  const widest = Math.max(0, ...rects.map((rect) => rect.right - left));
  if (widest > 0) {
    shown.style.width = `${Math.ceil(widest) + shown.offsetWidth - content.offsetWidth}px`;
  }
}

/**
 * Gives `target` the tooltip `text`, or none. While the pointer is on it its title is aside, so the new text waits there and the
 * attribute is not written, which would show the system's own tooltip; the same text is not written again either.
 */
export function retitle(target: HTMLElement, text: string | null): void {
  if (target === owner && movedTitle !== null) {
    movedTitle = text ?? "";
    // A tooltip already on screen, as one the keyboard focus brought to a toggle that Enter has just pressed, says the new text.
    if (tooltip !== null && !tooltip.hidden) {
      if (movedTitle === "") {
        dismissTooltip();
      } else {
        show(target);
      }
    }
  } else if (text === null) {
    target.removeAttribute("title");
  } else if (target.title !== text) {
    target.title = text;
    // One the keyboard focus brought, and still on screen, says the new text.
    if (target === owner && tooltip !== null && !tooltip.hidden) {
      show(target);
    }
  }
}

/** Places again the tooltip on screen of an element in `moved`, which went elsewhere, as a menu whose button moved. */
export function followTooltip(moved: HTMLElement): void {
  if (owner !== null && tooltip !== null && !tooltip.hidden && moved.contains(owner)) {
    show(owner);
  }
}

/**
 * Takes the tooltip away and stops it from coming, but leaves the owner as it is. The next one waits its delay, as after
 * Escape, a click or a scroll.
 */
export function dismissTooltip(): void {
  delay.dismissed();
  hide();
}

function hide(): void {
  window.clearTimeout(timer);
  if (tooltip !== null) {
    tooltip.hidden = true;
    // What it draws does not stay in the page, to be taken for what its element shows.
    tooltip.replaceChildren();
    if (owner !== null && owner.getAttribute("aria-describedby") === tooltip.id) {
      owner.removeAttribute("aria-describedby");
    }
  }
}

/**
 * Takes the tooltip away as its element is left, so that the next one comes at once, and gives the owner its title back unless
 * something gave it another meanwhile.
 */
function release(): void {
  delay.left(performance.now());
  hide();
  if (owner !== null && movedTitle !== null && !owner.getAttribute("title")) {
    owner.setAttribute("title", movedTitle);
  }
  owner = null;
  byPointer = false;
  movedTitle = null;
}

function made(): HTMLDivElement {
  tooltip = document.createElement("div");
  tooltip.id = "tooltip";
  tooltip.className = "tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  document.body.append(tooltip);
  return tooltip;
}
