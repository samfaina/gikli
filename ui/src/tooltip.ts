/*
 * The tooltip: what an element's title says, drawn in the UI's own style instead of the system's, after the
 * pointer rests on the element or the keyboard focuses it.
 *
 * Elements keep saying their tooltip with the title attribute, so it stays their accessible description. While
 * the pointer is on one, its title moves aside so the system's own tooltip does not show over this one, and it
 * comes back when the pointer leaves.
 *
 * An element can also give its tooltip content to draw, a card, which shows in place of the title. The title stays its
 * description.
 */

import { pathNodes } from "./dom";
import { placeList } from "./list-place";
import { pathsIn } from "./path-wrap";

/** How long the pointer rests on an element before its tooltip shows. */
const DELAY_MS = 500;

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
  document.addEventListener("focusout", () => {
    // The focus leaving an element does not take away the tooltip the pointer brought.
    if (!byPointer) {
      release();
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
  timer = window.setTimeout(() => show(element), DELAY_MS);
}

function show(element: Titled): void {
  // An element that no longer shows, as a button of a modal dialog that closed during the delay, has nowhere to anchor it.
  // Nor does a select with its list open show one, which would cover the list.
  if (!element.isConnected || element.getClientRects().length === 0 || element.matches('.select[aria-expanded="true"], .select-icon[aria-expanded="true"]')) {
    return;
  }
  const text = movedTitle ?? element.getAttribute("title") ?? "";
  const shown = tooltip ?? made();
  // A modal dialog is drawn over the whole page, so the tooltip of an element in one goes in the dialog, or it would be under it.
  const layer = element.closest("dialog[open]") ?? document.body;
  if (shown.parentElement !== layer) {
    layer.append(shown);
  }
  const draw = cards.get(element);
  shown.classList.toggle("tooltip-card", draw !== undefined);
  // Measured where it has the whole window's width, so its size does not depend on where the last one was.
  shown.style.left = "0";
  shown.style.top = "0";
  shown.hidden = false;
  if (!element.hasAttribute("aria-describedby")) {
    element.setAttribute("aria-describedby", shown.id);
  }
  const gap = parseFloat(getComputedStyle(shown).getPropertyValue("--space-3"));
  // An element may name another to have its tooltip at, as an editor taller than the window names the label over it.
  const anchorId = element.dataset.tooltipAnchor;
  const anchor = ((anchorId === undefined ? null : document.getElementById(anchorId)) ?? element).getBoundingClientRect();
  if (draw !== undefined) {
    placeCard(shown, text, draw, anchor, gap);
    return;
  }
  // A path in it breaks only after a separator, as a path does wherever the UI shows one (see Typography in DESIGN.md).
  shown.replaceChildren(...pathNodes(text, pathsIn(text)));
  const size = shown.getBoundingClientRect();
  // An element at the left edge of the window, as an item of the Navigation bar, has its tooltip at its right.
  if (element.dataset.tooltipSide === "right") {
    shown.style.top = `${Math.min(Math.max(gap, anchor.top + anchor.height / 2 - size.height / 2), window.innerHeight - size.height - gap)}px`;
    shown.style.left = `${anchor.right + gap}px`;
    return;
  }
  // An element at the right edge of the window, as a row of the menu of every tab, has its tooltip at its left.
  if (element.dataset.tooltipSide === "left") {
    shown.style.top = `${Math.min(Math.max(gap, anchor.top + anchor.height / 2 - size.height / 2), window.innerHeight - size.height - gap)}px`;
    shown.style.left = `${Math.max(gap, anchor.left - gap - size.width)}px`;
    return;
  }
  const below = anchor.bottom + gap + size.height <= window.innerHeight;
  const top = below ? anchor.bottom + gap : Math.max(gap, anchor.top - gap - size.height);
  const left = Math.min(Math.max(gap, anchor.left + anchor.width / 2 - size.width / 2), window.innerWidth - size.width - gap);
  shown.style.top = `${top}px`;
  shown.style.left = `${left}px`;
}

/**
 * Draws a card in `shown` and places it at the left edge of `anchor`, below it or above it, drawing less where neither side
 * holds it all. What is drawn is hidden from assistive technology, which gets `text`, the title, instead, so that the title
 * stays the description of its element.
 */
function placeCard(shown: HTMLElement, text: string, draw: DrawCard, anchor: DOMRect, gap: number): void {
  const description = document.createElement("span");
  description.className = "visually-hidden";
  description.textContent = text;
  const card = document.createElement("div");
  card.className = "tooltip-card-content";
  card.setAttribute("aria-hidden", "true");
  shown.replaceChildren(description, card);
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  // The most room a box that keeps clear of the anchor has, on the side that has more.
  const room = placeList(anchor, { width: 0, height: Infinity }, viewport, gap, true).maxHeight;
  draw(card, () => shown.getBoundingClientRect().height <= room);
  const size = shown.getBoundingClientRect();
  // One too tall for both sides even so, as a name of many lines, lies over its element to stay whole in the window.
  const place = placeList(anchor, size, viewport, gap, size.height <= room);
  shown.style.top = `${place.top}px`;
  shown.style.left = `${place.left}px`;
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

/** Takes the tooltip away and stops it from coming, but leaves the owner as it is. */
export function dismissTooltip(): void {
  window.clearTimeout(timer);
  if (tooltip !== null) {
    tooltip.hidden = true;
    // What a card draws does not stay in the page, to be taken for what its element shows.
    if (tooltip.classList.contains("tooltip-card")) {
      tooltip.replaceChildren();
    }
    if (owner !== null && owner.getAttribute("aria-describedby") === tooltip.id) {
      owner.removeAttribute("aria-describedby");
    }
  }
}

/** Takes the tooltip away, and gives its owner its title back unless something gave it another meanwhile. */
function release(): void {
  dismissTooltip();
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
