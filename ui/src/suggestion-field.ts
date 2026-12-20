// A text field that suggests values: it takes any text, and a suggestion only fills it. Its list is the floating list of a select,
// which typing narrows, the arrows move in with the cursor still in the field, and the chevron at its right opens whole. What the
// list shows and where the keys go is in `suggestions.ts`; this draws and listens.

import { createFloatingList } from "./floating-list";
import { suggestionKey, suggestionLookup, type DrawnFocus, type HeldKey, type Leaves } from "./suggestions";

export interface SuggestionField {
  /** The field is about something else: its list closes, and what it had is forgotten. */
  forget(): void;
  /** Reads whether there is anything to suggest: with nothing, the field shows no chevron, which would open nothing. */
  checkForAny(): void;
}

/** How long after the last key the suggestions that take reading are read, in milliseconds. */
const DELAY = 150;

/**
 * Makes `input`, a child of a `.field-with-suggestions`, suggest the values of `source`, which takes what the field holds, `""` for
 * all of them. It waits `delay` ms after the last key before it asks, and until the answer comes `leaves` narrows what it has, as
 * `source` would. Name the field with aria-label or aria-labelledby, which
 * names its list too. A keydown listener added after this one finds the keys it took as `defaultPrevented`.
 */
export function suggestValues(
  input: HTMLInputElement,
  source: (text: string) => readonly string[] | Promise<readonly string[]>,
  { delay = DELAY, leaves }: { delay?: number; leaves?: Leaves } = {},
): SuggestionField {
  let values: readonly string[] = [];
  /** Whether the `input` event under way is of a suggestion taken, which is not the user typing. */
  let filling = false;
  /** The key that was done with the list and may still be held down. */
  let held: HeldKey | null = null;

  // For the pointer alone, as the arrow keys open the list: it has no part in the name of the field, whose label holds it.
  const chevron = document.createElement("span");
  chevron.className = "field-chevron";
  chevron.dataset.testid = "field-chevron";
  chevron.setAttribute("aria-hidden", "true");
  input.after(chevron);

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-haspopup", "listbox");
  input.setAttribute("aria-expanded", "false");

  const list = createFloatingList(input, take, { opener: chevron });
  const lookup = suggestionLookup({ text: () => input.value, source, delay, leaves, draw });

  function draw(suggestions: readonly string[], focus: DrawnFocus): void {
    // A field that lost the focus, or stopped showing, while its suggestions were read opens no list.
    if (!list.isOpen() && (document.activeElement !== input || input.getClientRects().length === 0)) {
      return;
    }
    values = suggestions;
    const rows = suggestions.map((value) => ({ value, label: value }));
    if (rows.length === 0) {
      list.close();
    } else if (list.isOpen()) {
      list.setRows(rows, -1);
    } else {
      list.open(rows, -1, false);
    }
    if (focus === "none") {
      list.unfocus();
    } else if (focus !== "keep") {
      list.move(focus === "first" ? "Home" : "End");
    }
  }

  function close(): void {
    lookup.dismiss();
    list.close();
  }

  /** Fills the field with the suggestion `index`, as if the user had typed it. */
  function take(index: number): void {
    const value = values[index];
    close();
    if (value === undefined) {
      return;
    }
    input.value = value;
    input.setSelectionRange(value.length, value.length);
    filling = true;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    filling = false;
  }

  input.addEventListener("input", () => {
    if (!filling) {
      held = null;
      lookup.typed();
    }
  });
  input.addEventListener("keydown", (event) => {
    const does = suggestionKey(event, { open: list.isOpen(), inFocus: list.active() >= 0, held });
    switch (does) {
      case null:
        // What was asked for and has not come opens no list after the key that was done with the field.
        if (event.key === "Enter" || event.key === "Escape") {
          lookup.dismiss();
        }
        return;
      case "leave":
        close();
        return;
      case "back":
        list.unfocus();
        return;
    }
    // Nothing else takes it: Enter saves no form, and Escape leaves neither the view nor the dialog under the list.
    event.preventDefault();
    event.stopPropagation();
    switch (does) {
      case "open":
        lookup.show("typed", "none");
        break;
      case "open-first":
        lookup.show("typed", "first");
        break;
      case "open-last":
        lookup.show("typed", "last");
        break;
      case "move":
        // Up from the field goes to the last suggestion, as Down goes to the first.
        list.move(event.key === "ArrowUp" && list.active() < 0 ? "End" : event.key);
        break;
      case "take":
        take(list.active());
        held = "Enter";
        break;
      case "close":
        close();
        held = "Escape";
        break;
    }
  });
  input.addEventListener("keyup", (event) => {
    if (event.key === held) {
      held = null;
    }
  });
  input.addEventListener("focusout", close);
  // So that the focus is on the field, and the list it opens stays.
  chevron.addEventListener("mousedown", (event) => {
    event.preventDefault();
    input.focus();
  });
  chevron.addEventListener("click", () => {
    if (!lookup.pressChevron(list.isOpen())) {
      list.close();
    }
  });

  return {
    forget() {
      lookup.forget();
      list.close();
      chevron.hidden = false;
    },
    checkForAny() {
      lookup.checkForAny((any) => (chevron.hidden = !any));
    },
  };
}
