// The banner of an Operation in progress: a merge, rebase, revert or cherry-pick half done in the Repository in view. It is a capsule
// in the header of the view in view, in every view of its Project tab, with a bullet that names the operation and its step, the route
// of its commits, what goes where, how many files are in conflict, and its actions in the order the core gives them. The next step is
// the filled primary pill, Skip Commit a default button, and Abort a danger default one, apart from the others, since it throws away
// the resolution so far. It is a state, not news: it has no dismiss button, and it goes when the operation is over, whoever ended it.
// The core says what is half done and what it offers; what the banner says and which button is primary is decided in
// `operation-banner-text.ts`, which stations the route has in `operation-route.ts`, and what shows for the room there is in
// `operation-capsule-fit.ts`. This only draws them, and `operation-capsule.ts` gives the capsule its place in the header.

import type { OperationAction, OperationInProgress } from "./core";
import { bannerName, isResolving, primaryAction, type BannerWords, type Words } from "./operation-banner-text";
import type { CapsuleFit, PartWidths } from "./operation-capsule-fit";
import { describeOperationAction } from "./operation-in-progress";
import { routeStops } from "./operation-route";
import { retitle } from "./tooltip";
import { t, type StringKey } from "./strings";

/** What the banner does when the user presses one of its buttons. */
export interface OperationBannerActions {
  /** Opens the conflicts dialog on the Repository, to resolve the files in conflict. */
  resolve(): void;
  /** Takes `action`, any but Resolve, on the operation. Settles once it is done, and disables the buttons until then. */
  take(action: OperationAction): Promise<void>;
  /** Asks whether to abort the operation, and answers whether the user confirmed. Nothing waits while the question is open. */
  confirmAbort(): Promise<boolean>;
}

/** The banner as drawn, which shows more or less of itself for the room it has. */
export interface OperationBanner {
  readonly view: HTMLElement;
  /** All it says, whole, whatever shows: its accessible name. */
  readonly name: string;
  /** How wide each of its parts is, whole and in short. It shows all of them meanwhile, so its place shows it again after. */
  measure(): PartWidths;
  /** Shows what `fit` says. What gave way stays in its accessible name, and in the tooltip of what is left. */
  show(fit: CapsuleFit): void;
}

/** The buttons that open a dialog or ask first, which say so with an ellipsis, as the name of their action does not. */
const ASKING_LABELS: Partial<Record<OperationAction, StringKey>> = {
  resolve: "operationBannerButtonResolve",
  abort: "operationBannerButtonAbort",
};

const read = ({ key, values }: Words): string => t(key, values);

/**
 * The banner of `operation`, which says `words`. `repository` is how the tab names its Repository, null where the Project holds one.
 * It does not wait by itself: the tab disables its buttons while one action is taken (see {@link setBannerBusy}), which keeps them
 * disabled in a banner drawn again meanwhile.
 */
export function operationBannerView(
  operation: OperationInProgress,
  words: BannerWords,
  repository: string | null,
  actions: OperationBannerActions,
): OperationBanner {
  const name = bannerName(words, repository).map(read).join(", ");
  const view = document.createElement("div");
  view.className = "operation-capsule";
  view.dataset.testid = "operation-banner";
  view.dataset.kind = operation.kind;
  view.toggleAttribute("data-resolving", isResolving(operation));
  view.setAttribute("role", "group");
  view.setAttribute("aria-label", name);
  const said = document.createElement("div");
  said.className = "operation-said";
  const bullet = lengths("operation-bullet", words.bullet, words.shortBullet);
  const route = routeView(operation);
  const names = words.names === null ? null : namesView(words.names);
  const files = lengths("operation-files", words.files, words.shortFiles);
  said.append(bullet, ...(route === null ? [] : [route]), ...(names === null ? [] : [names.view]), files);
  const buttons = document.createElement("div");
  buttons.className = "operation-actions";
  buttons.append(...actionButtons(operation, actions));
  view.append(said, buttons);

  /** How wide each name asks to be, as last measured. */
  let asked: number[] = [];
  const shorten = (short: boolean): void => {
    view.toggleAttribute("data-short", short);
  };
  /** Shows the route and the names or not, each name up to `most` px, or as wide as it asks without it. */
  const showParts = (routeShown: boolean, namesShown: boolean, most: number | null): void => {
    route?.toggleAttribute("hidden", !routeShown);
    names?.view.toggleAttribute("hidden", !namesShown);
    for (const name of names?.each ?? []) {
      name.style.maxWidth = most === null ? "" : `${most}px`;
    }
  };

  return {
    view,
    name,
    measure() {
      view.removeAttribute("data-actions-below");
      // As it shows in short, with neither the route nor the names.
      showParts(false, false, null);
      shorten(true);
      const short = width(view);
      showParts(true, true, null);
      shorten(false);
      const { paddingLeft, paddingRight, columnGap } = getComputedStyle(view);
      asked = names?.each.map(width) ?? [];
      return {
        edges: parseFloat(paddingLeft) + parseFloat(paddingRight),
        gap: parseFloat(columnGap),
        bullet: width(bullet),
        route: route === null ? 0 : width(route),
        names: asked,
        // The names are rounded up, each by up to a px that the width of them all does not have.
        joint: names === null ? 0 : width(names.view) - asked.reduce((sum, name) => sum + name, 0) + asked.length,
        files: width(files),
        actions: width(buttons),
        short,
      };
    },
    show(fit) {
      showParts(fit.route, fit.names !== null, fit.names);
      shorten(fit.short);
      view.toggleAttribute("data-actions-below", fit.actionsBelow);
      names?.each.forEach((name, place) => retitle(name, asked[place]! > (fit.names ?? 0) ? name.textContent : null));
      retitle(said, fit.short || (names !== null && fit.names === null) ? bannerName(words, null).map(read).join(", ") : null);
    },
  };
}

/** Disables the buttons of `banner`, or enables them: every button waits while one action is taken. */
export function setBannerBusy(banner: HTMLElement, busy: boolean): void {
  for (const button of banner.querySelectorAll<HTMLButtonElement>("button")) {
    button.disabled = busy;
  }
}

/** The room `part` takes, in whole px, so that no sum of them comes out short. */
function width(part: Element): number {
  return Math.ceil(part.getBoundingClientRect().width);
}

/** A part of the words that has a short text too: it holds both, and the capsule shows one of them. */
function lengths(name: string, whole: Words, short: Words): HTMLElement {
  const part = document.createElement("span");
  part.className = name;
  const texts = [whole, short].map((words, place) => {
    const text = document.createElement("span");
    text.className = place === 0 ? "operation-whole" : "operation-short";
    text.textContent = read(words);
    return text;
  });
  part.append(...texts);
  return part;
}

/** What goes onto or into what: the names, which can be cut short, each strong, with the words around them. */
function namesView({ key, values }: Words): { view: HTMLElement; each: HTMLElement[] } {
  const view = document.createElement("span");
  view.className = "operation-names";
  const each: HTMLElement[] = [];
  // With no value given a text keeps its placeholders, which is where the names go.
  for (const piece of t(key).split(/(\{\w+\})/)) {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    const part = document.createElement("span");
    if (name !== undefined) {
      part.className = "operation-name";
      part.textContent = values[name] ?? "";
      each.push(part);
    } else if (piece.trim() === "") {
      continue;
    } else {
      part.textContent = piece.trim();
    }
    view.append(part);
  }
  return { view, each };
}

function actionButtons(operation: OperationInProgress, actions: OperationBannerActions): HTMLButtonElement[] {
  const primary = primaryAction(operation);
  return operation.actions.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = action === primary ? "button-primary" : action === "abort" ? "button-danger" : "";
    button.dataset.testid = "operation-banner-action";
    button.dataset.action = action;
    const asking = ASKING_LABELS[action];
    button.textContent = asking === undefined ? describeOperationAction(action) : t(asking);
    button.addEventListener("click", async () => {
      if (action === "resolve") {
        actions.resolve();
        return;
      }
      // Abort asks first, and changes nothing until the user confirms: the buttons keep what they are meanwhile, so that the focus
      // goes back to Abort when the question closes.
      if (action === "abort" && !(await actions.confirmAbort())) {
        return;
      }
      await actions.take(action);
    });
    return button;
  });
}

const SVG = "http://www.w3.org/2000/svg";

/** The route, in px: how far its stations are from each other, how large they are, half the ring of the stopped one, and how high the drawing is. */
const PITCH = 13;
const STATION = 3.5;
const STOPPED_STATION = 5.5;
const HALF_RING = 1.5;
const ROUTE_HEIGHT = 18;

/** The two lines of a merge: how wide the drawing is, how high each starts, and where they join. */
const MERGE = { width: 56, from: 4, into: 11, bend: 10, join: 42 };

/** The route of `operation`, or null when it has none: a station for each commit, or for a merge two lines that join. */
function routeView({ kind, step }: OperationInProgress): SVGSVGElement | null {
  if (kind === "merge") {
    const { width: wide, from, into, bend, join } = MERGE;
    const middle = (bend + join) / 2;
    return drawing(wide, [
      line(`M1 ${into} H${wide - 1}`, "done"),
      line(`M1 ${from} H${bend} C${middle} ${from} ${middle} ${into} ${join} ${into}`, "done"),
      station(join, into, "stopped"),
    ]);
  }
  const stops = step === null ? [] : routeStops(step);
  if (stops.length === 0) {
    return null;
  }
  const y = ROUTE_HEIGHT / 2;
  const x = (place: number): number => STOPPED_STATION + HALF_RING + place * PITCH;
  const lines: SVGElement[] = [];
  const stations: SVGElement[] = [];
  let before = 0;
  stops.forEach((stop, place) => {
    if (stop.kind === "stretch") {
      return;
    }
    if (place > 0) {
      const reached = stop.state === "left" ? "left" : "done";
      // Past a stretch its line is dashed, from the station before it to this one.
      lines.push(line(`M${x(before)} ${y} H${x(place)}`, reached, place - before > 1));
    }
    stations.push(station(x(place), y, stop.state));
    before = place;
  });
  // The stations cover the ends of the lines.
  return drawing(x(stops.length - 1) + STOPPED_STATION + HALF_RING, [...lines, ...stations]);
}

function drawing(wide: number, parts: SVGElement[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.classList.add("operation-route");
  svg.setAttribute("width", String(wide));
  svg.setAttribute("height", String(ROUTE_HEIGHT));
  svg.setAttribute("aria-hidden", "true");
  svg.append(...parts);
  return svg;
}

function line(path: string, state: "done" | "left", stretch = false): SVGElement {
  const drawn = document.createElementNS(SVG, "path");
  drawn.classList.add("operation-line");
  drawn.classList.toggle("operation-stretch", stretch);
  drawn.dataset.state = state;
  drawn.setAttribute("d", path);
  return drawn;
}

function station(x: number, y: number, state: "done" | "stopped" | "left"): SVGElement {
  const drawn = document.createElementNS(SVG, "circle");
  drawn.classList.add("operation-station");
  drawn.dataset.state = state;
  drawn.setAttribute("cx", String(x));
  drawn.setAttribute("cy", String(y));
  drawn.setAttribute("r", String(state === "stopped" ? STOPPED_STATION : STATION));
  return drawn;
}
