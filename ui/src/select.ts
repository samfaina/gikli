// The one way to offer a choice from a list: a button with the combobox role, which shows the option chosen and opens a floating
// list of them all. It is used as a native select is: its value is the option chosen, it says "change" when the user chooses
// another, and it is disabled or hidden as any button.

import { createFloatingList, type ListRow } from "./floating-list";
import { iconButton, type IconName } from "./icons";
import { choiceKey } from "./list-step";

/** An option of a select: its value, its name, and whether it only shows. */
export type SelectOption = ListRow;

export type Select = HTMLButtonElement & {
  /** Offers `options` in place of those before, with the first that can be chosen as the one chosen. */
  offer(options: readonly SelectOption[]): void;
};

/** A click on the name of a select puts the focus on it and opens nothing: a label would click its button. */
function leaveLabelsClosed(): void {
  document.addEventListener("click", (event) => {
    const label = event.target instanceof Element ? event.target.closest("label") : null;
    const control = label?.querySelector<HTMLElement>(":scope > .select");
    if (control != null && !control.contains(event.target as Node)) {
      event.preventDefault();
      control.focus();
    }
  });
}

let labelled = false;

/**
 * Makes `button` a select that is an icon button, for choices that run something and are no value to show, as the searches run
 * before: it shows the icon `symbol` alone, `name` is its accessible name and its tooltip, and no option of its list is chosen.
 */
export function makeIconSelect(button: HTMLButtonElement, symbol: IconName, name: string): Select {
  iconButton(button, symbol, name);
  return makeSelect(button, true);
}

/** Makes `button` a select, with no option until it offers some. Name it as any control: aria-label or aria-labelledby. */
export function makeSelect(button: HTMLButtonElement, iconOnly = false): Select {
  if (!labelled) {
    labelled = true;
    leaveLabelsClosed();
  }
  let options: readonly SelectOption[] = [];
  let chosen = -1;

  button.type = "button";
  button.classList.add(iconOnly ? "select-icon" : "select");
  button.setAttribute("role", "combobox");
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  const shown = document.createElement("span");
  shown.className = "select-value";
  const text = document.createElement("span");
  text.className = "select-text";
  text.append(shown);
  if (!iconOnly) {
    button.replaceChildren(text);
  }

  const list = createFloatingList(button, pick);

  /** Writes the option chosen. */
  function draw(): void {
    shown.textContent = options[chosen]?.label ?? "";
  }

  function pick(index: number): void {
    list.close();
    if (index === chosen || options[index] === undefined || options[index]!.disabled === true) {
      return;
    }
    chosen = index;
    draw();
    button.dispatchEvent(new Event("change", { bubbles: true }));
  }

  Object.defineProperty(button, "value", {
    get: () => options[chosen]?.value ?? "",
    set: (value: string) => {
      chosen = options.findIndex((option) => option.value === value);
      draw();
      list.setRows(options, chosen);
    },
  });

  // So that the focus is on it in every engine, WebKit's too, which gives a button none on a click.
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    button.focus();
  });
  button.addEventListener("click", () => {
    if (list.isOpen()) {
      list.close();
    } else {
      button.focus();
      list.open(options, chosen, false);
    }
  });
  button.addEventListener("keydown", (event) => {
    const does = choiceKey(event, list.isOpen(), list.isTyping());
    if (does === null) {
      return;
    }
    // The key moves the focus on, as with no list.
    if (does === "leave") {
      list.close();
      return;
    }
    // Nothing else takes it: Escape leaves neither the view nor the dialog under the list.
    event.preventDefault();
    event.stopPropagation();
    // A key held down is one press where it would open and close again and again.
    if (event.repeat && (does === "open" || does === "choose")) {
      return;
    }
    switch (does) {
      case "open":
        list.open(options, chosen, true);
        break;
      case "type":
        if (!list.isOpen()) {
          list.open(options, chosen, true);
        }
        list.type(event.key);
        break;
      case "move":
        list.move(event.key);
        break;
      case "choose":
        pick(list.active());
        break;
      case "close":
        list.close();
        break;
    }
  });
  // Where Space clicks a button as it is released.
  button.addEventListener("keyup", (event) => {
    if (event.key === " ") {
      event.preventDefault();
    }
  });

  return Object.assign(button as Select, {
    offer(offered: readonly SelectOption[]): void {
      options = offered;
      chosen = iconOnly ? -1 : offered.findIndex((option) => option.disabled !== true);
      // The names of the others, unseen in the same place as the one chosen: the select is as wide as the longest.
      const room = offered.map((option) => {
        const name = document.createElement("span");
        name.className = "select-room";
        name.setAttribute("aria-hidden", "true");
        name.dataset.label = option.label;
        return name;
      });
      text.replaceChildren(shown, ...room);
      draw();
      list.setRows(options, chosen);
    },
  });
}
