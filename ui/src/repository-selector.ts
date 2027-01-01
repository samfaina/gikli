// The Repository selector: in the Project tab in view of a Project of several Repositories, between the name of the Project and
// the close button, it chooses which one the views show. It also lists the Repositories gikli found in the Project's folder
// and not added, to add or ignore, those no longer valid, to remove, and those the user ignored, to add or offer again. It
// reads them from the Project, and its actions call the commands that change which Repositories the Project holds. The list stays
// open through them, so that several can follow and each can be taken back where it was made (#580).

import { addRepository, ignoreRepository, removeRepository, stopIgnoringRepository, type Project, type Repository } from "./core";
import { setWaiting } from "./dom";
import { createFloatingMenu } from "./floating-list";
import { icon, iconButton, type IconName } from "./icons";
import { pathInProject } from "./operations-view";
import { createRepositoryChanges } from "./repository-changes";
import { type ChoicePlace, type ChoiceRow, focusAfter } from "./repository-focus";
import { heldOutOfView, heldStates, markerOf, sameState, type RepositoryMarker, type RepositoryState } from "./repository-state";
import { t, type StringKey } from "./strings";
import { retitle } from "./tooltip";
import { showMarker } from "./tab-overflow-menu";

export interface RepositorySelectorHost {
  /** The user chose `repository` as the Repository in view. */
  chosen(repository: Repository): void;
  /** The user chose to change which Repositories the Project holds: `changed` or `report` follows once it is made. */
  changing(): void;
  /** The user changed which Repositories the Project holds, which is now `project`: `comes` is the root of the one to bring into view, if any. */
  changed(project: Project, comes: string | null): void;
  /** Shows an error from an action on the Repository at `root` that failed. */
  report(error: unknown, root: string): void;
}

export interface RepositorySelector {
  /** The selector, to put in the Project tab before its close button. It hides itself when the Project needs no selector. */
  readonly view: HTMLElement;
  /** Its list, to put out of the row of tabs, which scrolls and fades and would cut it off. */
  readonly menu: HTMLElement;
  /**
   * Shows the Repositories of `project`, with `inView` as the one the views show and `states` as what happens in each, by root: a
   * Repository with none is calm. An open list stays open, with the focus where it was.
   */
  show(project: Project, inView: Repository | null, states: ReadonlyMap<string, RepositoryState>): void;
  /**
   * What happens in the Repositories changed, as after a read of their changes or a long operation that started or ended: the
   * markers, the words that say them and the counts follow, in an open list too, without drawing it again.
   */
  update(states: ReadonlyMap<string, RepositoryState>): void;
  /** Whether its list is open, with the user in it. */
  isOpen(): boolean;
  /** Closes its list, if it is open. */
  close(): void;
}

/** Whether the tab of `project` shows a selector: when it has several Repositories, or others to add, ignore or remove. */
export function needsSelector(project: Project): boolean {
  return (
    project.repositories.length > 1 ||
    project.unregisteredRepositories.length > 0 ||
    project.invalidRepositories.length > 0 ||
    project.ignoredRepositories.length > 0
  );
}

/** How many characters of the name in view the selector keeps however little room there is: `--size-repository-name-min`. */
const KEPT_CHARACTERS = 4;

/** How many selectors were created in this page, so the id of each list is its own. */
let created = 0;

export function createRepositorySelector(host: RepositorySelectorHost): RepositorySelector {
  created += 1;
  const view = document.createElement("div");
  view.className = "repository-selector";
  view.dataset.testid = "repository-selector";
  view.hidden = true;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "button-ghost repository-selector-button";
  button.dataset.testid = "repository-selector-button";
  // What it does, for a screen reader: the tooltip says the name too, which the button's own name already has.
  button.setAttribute("aria-description", t("repositorySelectorTitle"));
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  const name = document.createElement("span");
  name.className = "repository-selector-name";
  // What happens in the Repositories out of view: the first by priority, as a tab marks it, right after the name. The words are in
  // the button's name.
  const summary = marker("repository-selector-summary");
  const shown = document.createElement("span");
  shown.className = "repository-selector-shown";
  shown.append(name, summary.slot);
  const count = document.createElement("span");
  count.className = "repository-selector-count";
  count.dataset.testid = "repository-selector-count";
  // Repositories no longer valid, in a pill of its own that a sign tells from the found count by its shape too.
  const invalidCount = document.createElement("span");
  invalidCount.className = "repository-selector-count repository-selector-count-invalid";
  invalidCount.dataset.testid = "repository-selector-invalid-count";
  button.append(icon("folder-git-2"), shown, count, invalidCount, icon("chevron-down"));

  const menu = document.createElement("div");
  menu.id = `repository-selector-menu-${created}`;
  menu.className = "context-menu repository-selector-menu";
  menu.dataset.testid = "repository-selector-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", t("repositorySelectorMenu"));
  button.setAttribute("aria-controls", menu.id);
  view.append(button);

  /** The changes the user chose in the list. The buttons of the rows whose change is not made yet wait. */
  const changes = createRepositoryChanges<Project>({ waitingChanged: showWaiting, made: showChanged, failed: host.report });

  /** What took the focus as the list was last drawn again with the focus in it. */
  let refocused: HTMLElement = menu;

  /** How many rows the list has drawn, so the id of each is its own. */
  let rows = 0;

  /** What the button and the list drew last, so that what happens in the Repositories changes only what depends on it. */
  let drawn: {
    roots: string[];
    inView: string | null;
    name: string;
    found: string | null;
    invalid: string | null;
    states: ReadonlyMap<string, RepositoryState>;
    options: Map<string, { marker: HTMLElement; option: HTMLButtonElement; takeOut: HTMLButtonElement; path: string; title: string }>;
  } = { roots: [], inView: null, name: "", found: null, invalid: null, states: new Map(), options: new Map() };

  // Up and Down go from Repository to Repository: with each button a stop, Down and Enter from the one in view would take it out.
  const floating = createFloatingMenu(menu, "li[data-root]");
  // The focus goes on to another row once a change is made, which an Enter held down would press too.
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
    }
  });
  // The list opens under the button, with the focus on the Repository in view.
  button.addEventListener("click", () => {
    if (floating.isOpen()) {
      floating.close();
    } else {
      floating.open({ button }, menu.querySelector<HTMLButtonElement>('[aria-current="true"]'));
    }
  });

  function show(project: Project, inView: Repository | null, states: ReadonlyMap<string, RepositoryState>): void {
    floating.redraw(() => draw(project, inView, states));
  }

  function draw(project: Project, inView: Repository | null, states: ReadonlyMap<string, RepositoryState>): void {
    // An open list stays open, with the focus on the same button when it is still there: the user may be in the middle of it.
    const wasIn = view.contains(document.activeElement) || menu.contains(document.activeElement);
    if (!needsSelector(project)) {
      floating.close();
    }
    const wasOpen = floating.isOpen();
    const was = wasOpen ? focusedChoice() : null;
    const before = was === null ? [] : choiceRows();
    view.hidden = !needsSelector(project);
    if (view.hidden && wasIn) {
      // The user was in the selector, and nothing is left to choose or change in it: the tab that held it takes the focus.
      view.closest(".project-tab")?.querySelector<HTMLElement>('[role="tab"]')?.focus();
    }
    const shownName = inView === null ? t("repositorySelectorNone") : pathInProject(project.folder, inView.root);
    name.textContent = shownName;
    // Only a longer name than what it keeps however little room there is can be cut; a shorter one takes its own width.
    button.toggleAttribute("data-long-name", shownName.length > KEPT_CHARACTERS);
    // The whole name, which the button cuts short past its most.
    button.dataset.tooltipNamed = shownName;
    retitle(button, `${shownName}\n${t("repositorySelectorTitle")}`);
    const found = project.unregisteredRepositories.length;
    count.hidden = found === 0;
    count.textContent = String(found);
    const foundText = found === 1 ? t("repositorySelectorFoundOne") : t("repositorySelectorFoundMany", { count: String(found) });
    count.title = foundText;
    const invalid = project.invalidRepositories.length;
    invalidCount.hidden = invalid === 0;
    invalidCount.replaceChildren(icon("triangle-alert"), document.createTextNode(String(invalid)));
    const invalidText = invalid === 1 ? t("repositorySelectorInvalidOne") : t("repositorySelectorInvalidMany", { count: String(invalid) });
    invalidCount.title = invalidText;
    drawn = {
      roots: project.repositories.map((repository) => repository.root),
      inView: inView?.root ?? null,
      name: shownName,
      found: found === 0 ? null : foundText,
      invalid: invalid === 0 ? null : invalidText,
      states: new Map(),
      options: new Map(),
    };

    const named = (repository: Repository): HTMLElement => {
      const label = document.createElement("span");
      label.className = "repository-selector-path";
      label.textContent = pathInProject(project.folder, repository.root);
      return label;
    };
    const options = project.repositories.map((repository) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "repository-option";
      option.dataset.testid = "repository-option";
      option.dataset.root = repository.root;
      option.title = repository.root;
      const current = repository.root === inView?.root;
      if (current) {
        option.setAttribute("aria-current", "true");
      }
      const optionMarker = marker("repository-option-marker");
      option.append(icon("check"), named(repository), optionMarker.slot);
      // Its tooltip, and whether it waits, follow what happens in the Repository: see `paint`.
      const takeOut = choiceButton(TAKE_OUT, project, repository);
      drawn.options.set(repository.root, {
        marker: optionMarker.mark,
        option,
        takeOut,
        path: pathInProject(project.folder, repository.root),
        title: "",
      });
      option.addEventListener("click", () => {
        changes.viewChosen();
        floating.close();
        button.focus();
        // The one in view too, which may only be there because the one chosen before it left: it stays once that one comes back.
        host.chosen(repository);
      });
      const item = emptyRow("repository-row", repository);
      item.append(option, takeOut);
      tipsBeside(item);
      return item;
    });

    /**
     * A row of `repository` with the buttons that change whether the Project holds it, and `reason`, if given, why it is there.
     * Each button is described by the Repository's path and the reason, as the focus goes to the buttons and not to the path.
     */
    const row = (testId: string, repository: Repository, reason: string | null, choices: Choice[]): HTMLElement => {
      const item = emptyRow("repository-choice", repository);
      item.dataset.testid = testId;
      const label = named(repository);
      label.id = `${item.id}-path`;
      label.title = reason ?? repository.root;
      const described = [label.id];
      const extra: HTMLElement[] = [];
      if (reason !== null) {
        const why = document.createElement("span");
        why.id = `${label.id}-reason`;
        why.hidden = true;
        why.textContent = reason;
        described.push(why.id);
        extra.push(why);
      }
      const buttons = choices.map((choice) => {
        const made = choiceButton(choice, project, repository);
        made.setAttribute("aria-describedby", described.join(" "));
        return made;
      });
      item.append(label, ...buttons, ...extra);
      tipsBeside(item);
      return item;
    };
    menu.replaceChildren(
      ...group("repositories", t("repositoriesTitle"), options),
      ...group(
        "unregistered-repositories",
        t("unregisteredRepositoriesTitle"),
        project.unregisteredRepositories.map((repository) => row("found-repository", repository, null, [ADD, IGNORE])),
      ),
      ...group(
        "invalid-repositories",
        t("invalidRepositoriesTitle"),
        project.invalidRepositories.map((repository) =>
          row("invalid-repository", repository, t("invalidRepositoryTitle", { root: repository.root }), [REMOVE]),
        ),
      ),
      ...group(
        "ignored-repositories",
        t("ignoredRepositoriesTitle"),
        project.ignoredRepositories.map((repository) => row("ignored-repository", repository, null, [ADD, STOP_IGNORING])),
      ),
    );
    paint(states);
    if (wasOpen && was !== null) {
      const place = focusAfter(was, before, choiceRows());
      refocused = (place === null ? null : buttonAt(place)) ?? menu;
      refocused.focus();
    }
  }

  /**
   * The button that takes `choice` on `repository` in `project`. The list stays open, and draws the Project again once the change
   * is made.
   */
  function choiceButton(choice: Choice, project: Project, repository: Repository): HTMLButtonElement {
    const made = document.createElement("button");
    made.type = "button";
    made.dataset.testid = choice.testId;
    const path = pathInProject(project.folder, repository.root);
    // A Repository's path the tooltip names may hold spaces.
    made.dataset.tooltipNamed = path;
    if (choice.icon !== undefined) {
      iconButton(made, choice.icon, t(choice.text, { path }));
      made.classList.add("repository-icon-action");
    } else {
      made.classList.add("repository-action");
      made.textContent = t(choice.text);
    }
    made.addEventListener("click", () => {
      if (made.getAttribute("aria-disabled") === "true") {
        return;
      }
      // A click leaves the focus where it was in the list, and the row the user is on is this one.
      made.focus();
      host.changing();
      changes.choose(repository.root, choice.adds === true, () => choice.act(project.folder, repository));
    });
    return made;
  }

  /** Shows `project` once a change is made: with the Repository at `root` in view when `comesIntoView`. */
  function showChanged(project: Project, root: string, comesIntoView: boolean): void {
    floating.redraw(() => {
      host.changed(project, comesIntoView ? root : null);
      // The Log and the Stashes take the focus as they open on another Repository, and the user is still in the list.
      if (floating.isOpen() && !menu.contains(document.activeElement)) {
        refocused.focus();
      }
    });
  }

  /**
   * Shows as waiting the buttons that change a Repository whose change is not made yet, and the one that takes out a Repository
   * where an operation runs, which the core refuses. They keep the focus they may have, so that the list stays open.
   */
  function showWaiting(): void {
    for (const made of menu.querySelectorAll<HTMLElement>(".repository-action, .repository-icon-action")) {
      const root = made.closest<HTMLElement>("li")!.dataset.root!;
      const running = made.dataset.testid === TAKE_OUT.testId && drawn.states.get(root)?.running === true;
      setWaiting(made, running || changes.waits(root));
    }
  }

  /** A row of the list for `repository`, with an id of its own and nothing in it yet. */
  function emptyRow(className: string, repository: Repository): HTMLElement {
    rows += 1;
    const row = document.createElement("li");
    row.id = `${menu.id}-row-${rows}`;
    row.className = className;
    row.dataset.root = repository.root;
    return row;
  }

  /** Has the tooltips of `row` at its right, so that they never cover its buttons nor the rows around it. */
  function tipsBeside(row: HTMLElement): void {
    for (const titled of row.querySelectorAll<HTMLElement>("[title], .repository-icon-action")) {
      titled.dataset.tooltipSide = "right";
      titled.dataset.tooltipAnchor = row.id;
    }
  }

  /** The rows of the list as it is drawn, each with the test ids of its buttons. */
  function choiceRows(): ChoiceRow[] {
    return [...menu.querySelectorAll<HTMLElement>("li[data-root]")].map((row) => ({
      group: groupOf(row),
      root: row.dataset.root!,
      actions: [...row.querySelectorAll<HTMLElement>("button")].map((found) => found.dataset.testid!),
    }));
  }

  /** The button of the list that has the focus, null when none does. */
  function focusedChoice(): ChoicePlace | null {
    const focused = document.activeElement;
    const row = focused instanceof HTMLButtonElement && menu.contains(focused) ? focused.closest<HTMLElement>("li[data-root]") : null;
    return row === null ? null : { group: groupOf(row), root: row.dataset.root!, action: (focused as HTMLElement).dataset.testid! };
  }

  /** The button at `place`, as the list is drawn now. */
  function buttonAt(place: ChoicePlace): HTMLElement | null {
    const row = [...menu.querySelectorAll<HTMLElement>("li[data-root]")].find((found) => found.dataset.root === place.root && groupOf(found) === place.group);
    return [...(row?.querySelectorAll<HTMLElement>("button") ?? [])].find((found) => found.dataset.testid === place.action) ?? null;
  }

  /** What happens in the Repositories, in the button and in the rows of the list: the markers and the words that say them. */
  function paint(states: ReadonlyMap<string, RepositoryState>): void {
    for (const [root, row] of drawn.options) {
      const state = states.get(root) ?? CALM;
      const held = heldStates(state).map(stateWords);
      showMarker(row.marker, markerOf(state));
      // Written only when it changes, as a title set again under the pointer would bring the system's own tooltip.
      const title = held.length === 0 ? root : `${root}\n${held.join("\n")}`;
      if (title !== row.title) {
        row.title = title;
        row.option.title = title;
      }
      retitle(row.takeOut, t(state.running ? "takeOutRepositoryWaits" : "takeOutRepositoryTitle", { path: row.path }));
      if (held.length === 0) {
        row.option.removeAttribute("aria-label");
      } else {
        row.option.setAttribute("aria-label", t("repositoryOptionLabel", { path: row.path, states: held.join(". ") }));
      }
    }
    const out = heldOutOfView(states, drawn.roots, drawn.inView);
    showMarker(summary.mark, out[0] ?? null);
    button.setAttribute(
      "aria-label",
      [
        t("repositorySelectorLabel", { name: drawn.name }),
        ...(out.length === 0 ? [] : [t("repositorySelectorOutOfView", { states: out.map(stateWords).join(". ") })]),
        ...(drawn.found === null ? [] : [drawn.found]),
        ...(drawn.invalid === null ? [] : [drawn.invalid]),
      ].join(", "),
    );
    drawn.states = states;
    showWaiting();
  }

  function update(states: ReadonlyMap<string, RepositoryState>): void {
    if (!drawn.roots.every((root) => sameState(drawn.states.get(root), states.get(root)))) {
      paint(states);
    }
  }

  return { view, menu, show, update, isOpen: floating.isOpen, close: floating.close };
}

/** A Repository where nothing happens. */
const CALM: RepositoryState = { running: false, operationInProgress: false, changes: false };

/** What a state says, in words. */
function stateWords(state: RepositoryMarker): string {
  switch (state) {
    case "running":
      return t("repositoryStateRunning");
    case "operationInProgress":
      return t("repositoryStateOperationInProgress");
    case "changes":
      return t("repositoryStateChanges");
  }
}

/**
 * A marker, drawn as a Project tab draws its own, and hidden from assistive technology: the words go in names and tooltips. It sits
 * in a `slot` that keeps its room while the marker is hidden, so that the button and the rows do not change width, and what follows
 * them does not move, each time what happens in a Repository changes.
 */
function marker(testId: string): { slot: HTMLElement; mark: HTMLElement } {
  const slot = document.createElement("span");
  slot.className = "repository-marker-slot";
  slot.setAttribute("aria-hidden", "true");
  const mark = document.createElement("span");
  mark.className = "project-tab-marker";
  mark.dataset.testid = testId;
  mark.hidden = true;
  slot.append(mark);
  return { slot, mark };
}

/** A button that changes whether the Project holds a Repository. */
interface Choice {
  testId: string;
  /** Its word, or with an `icon` its name, which says the path too. */
  text: StringKey;
  icon?: IconName;
  act: (folder: string, repository: Repository) => Promise<Project>;
  /** Whether it adds the Repository, which then comes into view. */
  adds?: boolean;
}

const ADD: Choice = { testId: "add-repository", text: "addRepository", act: addRepository, adds: true };
const IGNORE: Choice = { testId: "ignore-repository", text: "ignoreRepository", icon: "eye-off", act: ignoreRepository };
const STOP_IGNORING: Choice = { testId: "stop-ignoring-repository", text: "stopIgnoringRepository", icon: "eye", act: stopIgnoringRepository };
/** Of one no longer valid, which nothing offers again. */
const REMOVE: Choice = { testId: "remove-repository", text: "removeRepository", act: removeRepository };
/** Of a valid one, which is then offered again. */
const TAKE_OUT: Choice = { testId: "take-out-repository", text: "takeOutRepository", icon: "x", act: removeRepository };

/** The group of the list `row` is in, by its test id. */
function groupOf(row: HTMLElement): string {
  return row.closest<HTMLElement>("section")!.dataset.testid!;
}

/** A group of the list, with its heading and its `items`: nothing when it has none. */
function group(testId: string, title: string, items: HTMLElement[]): HTMLElement[] {
  if (items.length === 0) {
    return [];
  }
  const section = document.createElement("section");
  section.className = "repository-selector-group";
  section.dataset.testid = testId;
  const heading = document.createElement("h3");
  heading.className = "group-header";
  heading.textContent = title;
  const list = document.createElement("ul");
  list.append(...items);
  section.append(heading, list);
  return [section];
}
