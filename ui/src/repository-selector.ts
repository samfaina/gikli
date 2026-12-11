// The Repository selector: left of the view title in the tab of a Project of several Repositories, it chooses which one the
// views show. It also lists the Repositories gikli found in the Project's folder and not added, to add or ignore, those no
// longer valid, to remove, and those the user ignored, to add after all. It reads them from the Project, and its actions call
// the commands that change which Repositories the Project holds.

import { addRepository, ignoreRepository, removeRepository, type Project, type Repository } from "./core";
import { icon } from "./icons";
import { pathInProject } from "./operations-view";
import { t, type StringKey } from "./strings";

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
  /** Shows the Repositories of `project`, with `inView` as the one the views show. */
  show(project: Project, inView: Repository | null): void;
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
  label.append(name, sizers);
  const count = document.createElement("span");
  count.className = "repository-selector-count";
  count.dataset.testid = "repository-selector-count";
  button.append(icon("folder-git-2"), label, count, icon("chevron-down"));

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
    if (!(event.relatedTarget instanceof Node && (menu.contains(event.relatedTarget) || event.relatedTarget === button))) {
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

  function show(project: Project, inView: Repository | null): void {
    close();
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
    button.setAttribute("aria-label", [t("repositorySelectorLabel", { name: shownName }), ...(found === 0 ? [] : [foundText])].join(", "));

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
      option.append(icon("check"), named(repository));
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
  }

  return { view, show, close };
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
