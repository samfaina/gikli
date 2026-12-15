// The Repository selector: left of the view title in the tab of a Project of several Repositories, it chooses which one the
// views show. It also lists the Repositories gikli found in the Project's folder and not added, to add or ignore, those no
// longer valid, to remove, and those the user ignored, to add after all. It reads them from the Project, and its actions call
// the commands that change which Repositories the Project holds.

import { addRepository, ignoreRepository, removeRepository, type Project, type Repository } from "./core";
import { icon } from "./icons";
import { pathInProject } from "./operations-view";
import { heldOutOfView, heldStates, markerOf, sameState, type RepositoryMarker, type RepositoryState } from "./repository-state";
import { t, type StringKey } from "./strings";
import { showMarker } from "./tab-overflow-menu";

export interface RepositorySelectorHost {
  /** The user chose `repository` as the Repository in view. */
  chosen(repository: Repository): void;
  /** The user changed which Repositories the Project holds, which is now `project`: `added` is the one added, if any. */
  changed(project: Project, added: Repository | null): void;
  /** Shows an error from an action that failed. */
  report(error: unknown): void;
}

export interface RepositorySelector {
  /** The selector, to put left of the title of the view in view. It hides itself when the Project needs no selector. */
  readonly view: HTMLElement;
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
  button.className = "repository-selector-button";
  button.dataset.testid = "repository-selector-button";
  button.title = t("repositorySelectorTitle");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  const name = document.createElement("span");
  name.className = "repository-selector-name";
  // The names of the Project's other Repositories, unseen in the same place as the one in view: the button is as wide as the
  // widest, so the title and the actions after it stay where they are when the user chooses another.
  const sizers = document.createElement("span");
  sizers.className = "repository-selector-sizers";
  sizers.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "repository-selector-label";
  // What happens in the Repositories out of view: the first by priority, as a tab marks it, right after the name. The words are in
  // the button's name.
  const summary = marker("repository-selector-summary");
  const shown = document.createElement("span");
  shown.className = "repository-selector-shown";
  shown.append(name, summary.slot);
  label.append(shown, sizers);
  const count = document.createElement("span");
  count.className = "repository-selector-count";
  count.dataset.testid = "repository-selector-count";
  // Repositories no longer valid, in a pill of its own that a sign tells from the found count by its shape too.
  const invalidCount = document.createElement("span");
  invalidCount.className = "repository-selector-count repository-selector-count-invalid";
  invalidCount.dataset.testid = "repository-selector-invalid-count";
  button.append(icon("folder-git-2"), label, count, invalidCount, icon("chevron-down"));

  const menu = document.createElement("div");
  menu.id = `repository-selector-menu-${created}`;
  menu.className = "context-menu repository-selector-menu";
  menu.dataset.testid = "repository-selector-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", t("repositorySelectorMenu"));
  menu.tabIndex = -1;
  menu.hidden = true;
  button.setAttribute("aria-controls", menu.id);
  view.append(button, menu);

  /** Whether a change of the Repositories the Project holds, which the user chose in the list, is under way. */
  let changing = false;

  /** How many rows with buttons the list has drawn, so the id of each is its own. */
  let rows = 0;

  /** What the button and the list drew last, so that what happens in the Repositories changes only what depends on it. */
  let drawn: {
    roots: string[];
    inView: string | null;
    name: string;
    found: string | null;
    invalid: string | null;
    states: ReadonlyMap<string, RepositoryState>;
    options: Map<string, { marker: HTMLElement; option: HTMLButtonElement; path: string; title: string }>;
  } = { roots: [], inView: null, name: "", found: null, invalid: null, states: new Map(), options: new Map() };

  /** Whether the list is being drawn again, which takes the focus from it for a moment without the user leaving it. */
  let redrawing = false;

  button.addEventListener("click", () => {
    if (menu.hidden) {
      open();
    } else {
      close();
    }
  });
  // So that clicking in the list does not take the focus from it, which would close it first.
  menu.addEventListener("mousedown", (event) => event.preventDefault());
  menu.addEventListener("focusout", (event) => {
    if (!redrawing && !(event.relatedTarget instanceof Node && (menu.contains(event.relatedTarget) || event.relatedTarget === button))) {
      close();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const from = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      // The list closes, and not the view under it, as the Log does on Escape.
      event.stopPropagation();
      close();
      button.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const to = from === -1 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (from + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items[to]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    }
  });

  /** Opens the list under the button, with the focus on the Repository in view. */
  function open(): void {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    const under = button.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(menu).getPropertyValue("--space-2"));
    menu.style.left = `${Math.max(0, Math.min(under.left, window.innerWidth - menu.offsetWidth))}px`;
    menu.style.top = `${under.bottom + gap}px`;
    (menu.querySelector<HTMLButtonElement>('[aria-current="true"]') ?? menu.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
  }

  function close(): void {
    if (!menu.hidden) {
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
    }
  }

  function show(project: Project, inView: Repository | null, states: ReadonlyMap<string, RepositoryState>): void {
    // Whatever happens while it is drawn again, the list closes again when the focus leaves it.
    redrawing = true;
    try {
      draw(project, inView, states);
    } finally {
      redrawing = false;
    }
  }

  function draw(project: Project, inView: Repository | null, states: ReadonlyMap<string, RepositoryState>): void {
    // An open list stays open, with the focus on the same button when it is still there: the user may be in the middle of it.
    if (!needsSelector(project)) {
      close();
    }
    const wasOpen = !menu.hidden;
    const refocus = wasOpen ? focusedChoice() : null;
    view.hidden = !needsSelector(project);
    const shownName = inView === null ? t("repositorySelectorNone") : pathInProject(project.folder, inView.root);
    name.textContent = shownName;
    // No Repository too, which shows while none is in view.
    sizers.replaceChildren(
      ...[t("repositorySelectorNone"), ...project.repositories.map((repository) => pathInProject(project.folder, repository.root))].map((text) => {
        const sizer = document.createElement("span");
        sizer.textContent = text;
        return sizer;
      }),
    );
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
      option.dataset.tooltipSide = "right";
      const current = repository.root === inView?.root;
      if (current) {
        option.setAttribute("aria-current", "true");
      }
      const optionMarker = marker("repository-option-marker");
      option.append(icon("check"), named(repository), optionMarker.slot);
      drawn.options.set(repository.root, {
        marker: optionMarker.mark,
        option,
        path: pathInProject(project.folder, repository.root),
        title: "",
      });
      option.addEventListener("click", () => {
        close();
        button.focus();
        if (!current) {
          host.chosen(repository);
        }
      });
      const item = document.createElement("li");
      item.append(option);
      return item;
    });

    /**
     * A row of `repository` with the buttons that change whether the Project holds it, and `reason`, if given, why it is there.
     * Each button is described by the Repository's path and the reason, as the focus goes to the buttons and not to the path.
     */
    const row = (testId: string, repository: Repository, reason: string | null, choices: Choice[]): HTMLElement => {
      const item = document.createElement("li");
      item.className = "repository-choice";
      item.dataset.testid = testId;
      item.dataset.root = repository.root;
      rows += 1;
      const label = named(repository);
      label.id = `${menu.id}-row-${rows}`;
      label.title = reason ?? repository.root;
      label.dataset.tooltipSide = "right";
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
        const made = document.createElement("button");
        made.type = "button";
        made.setAttribute("aria-describedby", described.join(" "));
        made.className = choice.danger ? "button-ghost button-danger" : "button-ghost";
        made.dataset.testid = choice.testId;
        made.textContent = t(choice.text);
        made.addEventListener("click", async () => {
          // One change at a time: the list closes at once, and shows the Project again once the change is made.
          if (changing) {
            return;
          }
          changing = true;
          close();
          button.focus();
          try {
            host.changed(await choice.act(project.folder, repository), choice.adds ? repository : null);
          } catch (error) {
            host.report(error);
          } finally {
            changing = false;
          }
        });
        return made;
      });
      item.append(label, ...buttons, ...extra);
      return item;
    };
    const add: Choice = { testId: "add-repository", text: "addRepository", act: addRepository, adds: true };
    const ignore: Choice = { testId: "ignore-repository", text: "ignoreRepository", act: ignoreRepository };
    const remove: Choice = { testId: "remove-repository", text: "removeRepository", act: removeRepository, danger: true };

    menu.replaceChildren(
      ...group("repositories", t("repositoriesTitle"), options),
      ...group(
        "unregistered-repositories",
        t("unregisteredRepositoriesTitle"),
        project.unregisteredRepositories.map((repository) => row("found-repository", repository, null, [add, ignore])),
      ),
      ...group(
        "invalid-repositories",
        t("invalidRepositoriesTitle"),
        project.invalidRepositories.map((repository) =>
          row("invalid-repository", repository, t("invalidRepositoryTitle", { root: repository.root }), [remove]),
        ),
      ),
      ...group(
        "ignored-repositories",
        t("ignoredRepositoriesTitle"),
        project.ignoredRepositories.map((repository) => row("ignored-repository", repository, null, [add])),
      ),
    );
    paint(states);
    if (wasOpen) {
      // Taking the focus out of the list as it was drawn again may have closed it.
      menu.hidden = false;
      button.setAttribute("aria-expanded", "true");
      if (refocus !== null) {
        (refocus() ?? menu.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? menu).focus();
      }
    }
  }

  /**
   * Gives back, once the list is drawn again, the element of it that has the focus now: null when the focus is not in the list.
   * Each is found by the root of its row and its own test id.
   */
  function focusedChoice(): (() => HTMLElement | null) | null {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || !menu.contains(focused)) {
      return null;
    }
    const root = focused.closest<HTMLElement>("[data-root]")?.dataset.root;
    const testId = focused.dataset.testid;
    return () =>
      [...menu.querySelectorAll<HTMLElement>("[data-root]")]
        .filter((row) => row.dataset.root === root)
        .flatMap((row) => [row, ...row.querySelectorAll<HTMLElement>("button")])
        .find((found) => found.matches("button") && found.dataset.testid === testId) ?? null;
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
  }

  function update(states: ReadonlyMap<string, RepositoryState>): void {
    if (!drawn.roots.every((root) => sameState(drawn.states.get(root), states.get(root)))) {
      paint(states);
    }
  }

  return { view, show, update, close };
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
  text: StringKey;
  act: (folder: string, repository: Repository) => Promise<Project>;
  /** Whether it adds the Repository, which then comes into view. */
  adds?: boolean;
  /** Whether it takes the Repository away from the Project. */
  danger?: boolean;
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
