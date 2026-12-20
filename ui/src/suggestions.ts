// What a text field that suggests values shows, and where its keys go, with no DOM, so the rules are tested on their own
// (ADR-0014). `suggestion-field.ts` draws the field and its list.

/** A key press on the field, as a `KeyboardEvent` says it. */
export interface SuggestionKeyPress {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  repeat: boolean;
}

/**
 * What a key does on a field with suggestions: opens its list on no suggestion, on the first or on the last, moves in it, takes the
 * suggestion in focus, closes the list, closes it and lets the key do what it does in the field, goes back from the list to the
 * text, or does nothing at all.
 */
export type SuggestionKey = "open" | "open-first" | "open-last" | "move" | "take" | "close" | "leave" | "back" | "ignore";

/** A key that was done with the list, and may still be held down: Enter, which took a suggestion, or Escape, which closed it. */
export type HeldKey = "Enter" | "Escape";

/**
 * What `event` does on a field with suggestions, with its list `open` or not and a suggestion `inFocus` or none, while the key
 * `held` was done with the list. Null for a key that only does what it does in any text field.
 */
export function suggestionKey(
  event: SuggestionKeyPress,
  { open, inFocus, held }: { open: boolean; inFocus: boolean; held: HeldKey | null },
): SuggestionKey | null {
  if (event.isComposing) {
    return null;
  }
  // Still held down, it is one press: it saves nothing, goes nowhere and leaves no dialog.
  if (event.repeat && event.key === held) {
    return "ignore";
  }
  // Ctrl+Enter, Cmd+Enter on a Mac, saves a form: it takes what is in focus, or the form would be saved without it.
  if (event.key === "Enter") {
    return !open ? null : inFocus ? "take" : "leave";
  }
  if (event.ctrlKey || event.metaKey) {
    return null;
  }
  // By its code too: WebKitGTK reports Shift+Tab with "Unidentified" as its key.
  if (event.key === "Tab" || event.code === "Tab") {
    return open ? "leave" : null;
  }
  const vertical = event.key === "ArrowDown" || event.key === "ArrowUp";
  // Shift with an arrow selects text in the field.
  if (vertical ? event.shiftKey : event.altKey) {
    return null;
  }
  switch (event.key) {
    case "ArrowDown":
    case "ArrowUp":
      if (open) {
        return "move";
      }
      return event.altKey ? "open" : event.key === "ArrowDown" ? "open-first" : "open-last";
    case "PageUp":
    case "PageDown":
      return open ? "move" : null;
    case "Escape":
      return open ? "close" : null;
    case "ArrowLeft":
    case "ArrowRight":
    case "Home":
    case "End":
      return open && inFocus ? "back" : null;
    default:
      return null;
  }
}

/** The `suggestions` that `text` leaves: those that hold it, whatever the case, in their order. */
export function narrow(suggestions: readonly string[], text: string): string[] {
  const typed = text.toLocaleLowerCase();
  return suggestions.filter((suggestion) => suggestion.toLocaleLowerCase().includes(typed));
}

/** Which of the `suggestions` a text leaves, as {@link narrow} says. */
export type Leaves = (suggestions: readonly string[], text: string) => string[];

/**
 * The `prefixes` of branch names that `text` leaves a new branch: those that start with it, whatever the case, other than itself.
 * The core suggests them so; this narrows the ones at hand until it answers.
 */
export function narrowPrefixes(prefixes: readonly string[], text: string): string[] {
  const typed = text.toLocaleLowerCase();
  return prefixes.filter((prefix) => prefix !== text && prefix.toLocaleLowerCase().startsWith(typed));
}

/** Where the focus goes in a list drawn: to none, or it stays on the suggestion it was on, or goes to the first or to the last. */
export type DrawnFocus = "none" | "keep" | "first" | "last";

/** Which suggestions a field shows, and when. */
export interface SuggestionLookup {
  /** The user typed: the list narrows at once, and is asked for again once they stop. */
  typed(): void;
  /** The user opened the list: of what the text leaves, or the `whole` one, with the focus at `focus`. */
  show(which: "typed" | "whole", focus: Exclude<DrawnFocus, "keep">): void;
  /**
   * The user pressed the chevron, with the list `open` or not: it opens the whole list or, when that is what is open or on its
   * way, dismisses it and answers false, for the list to close.
   */
  pressChevron(open: boolean): boolean;
  /** The list was closed: nothing still on its way opens it again. */
  dismiss(): void;
  /** The field is about something else, so what it had is of no use. */
  forget(): void;
  /** Says whether there is any suggestion at all, unless the field is about something else by then. */
  checkForAny(found: (any: boolean) => void): void;
}

/**
 * The suggestions of a field, read through `source`, which takes what the field holds, `""` for all of them, and may answer later.
 * `draw` shows them, in the list it opens or in the one open. It waits `delay` ms after the last key before it asks, none for a
 * `source` that has them at hand.
 */
export function suggestionLookup({
  text,
  source,
  delay,
  leaves = narrow,
  draw,
}: {
  text: () => string;
  source: (text: string) => readonly string[] | Promise<readonly string[]>;
  delay: number;
  leaves?: Leaves;
  draw: (suggestions: readonly string[], focus: DrawnFocus) => void;
}): SuggestionLookup {
  let held: readonly string[] = [];
  /** Tells the answer to the latest question from one that a later one overtook, or that is no longer wanted. */
  let latest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Tells what the field is about from what it was about before it forgot. */
  let subject = 0;
  /** Whether the whole list is what the user last asked for, and whether what they asked for is still on its way. */
  let askedWhole = false;
  let pending = false;

  function drop(): void {
    clearTimeout(timer);
    latest += 1;
    askedWhole = false;
    pending = false;
  }

  function ask(whole: boolean, focus: DrawnFocus): void {
    drop();
    askedWhole = whole;
    pending = true;
    const question = latest;
    const answer = (found: readonly string[]): void => {
      if (question === latest) {
        pending = false;
        held = found;
        draw(whole ? held : leaves(held, text()), focus);
      }
    };
    const found = source(whole ? "" : text());
    if (found instanceof Promise) {
      // Without suggestions the user can still type the whole value.
      void found.then(answer, () => answer([]));
    } else {
      answer(found as readonly string[]);
    }
  }

  return {
    typed() {
      drop();
      draw(leaves(held, text()), "none");
      if (delay === 0) {
        ask(false, "keep");
      } else {
        timer = setTimeout(() => ask(false, "keep"), delay);
      }
    },
    show: (which, focus) => ask(which === "whole", focus),
    pressChevron(open) {
      if (askedWhole && (open || pending)) {
        drop();
        return false;
      }
      ask(true, "none");
      return true;
    },
    dismiss: drop,
    forget() {
      drop();
      held = [];
      subject += 1;
    },
    checkForAny(found) {
      const about = subject;
      // One that cannot be read says nothing: the list may yet be read once it is opened.
      void Promise.resolve(source("")).then(
        (all) => about === subject && found(all.length > 0),
        () => {},
      );
    },
  };
}
