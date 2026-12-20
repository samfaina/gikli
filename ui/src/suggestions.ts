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

/**
 * What `event` does on a field with suggestions, with its list `open` or not and a suggestion `inFocus` or none, just after the
 * key that `took` one. Null for a key that only does what it does in any text field.
 */
export function suggestionKey(
  event: SuggestionKeyPress,
  { open, inFocus, took }: { open: boolean; inFocus: boolean; took: boolean },
): SuggestionKey | null {
  if (event.isComposing) {
    return null;
  }
  // The Enter that took a suggestion, still held down: one press, which saves nothing and goes nowhere.
  if (event.key === "Enter" && event.repeat && took) {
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

/** Where the focus goes in a list drawn: to none, or it stays on the suggestion it was on, or goes to the first or to the last. */
export type DrawnFocus = "none" | "keep" | "first" | "last";

/** Which suggestions a field shows, and when. */
export interface SuggestionLookup {
  /** The user typed: the list narrows at once, and is asked for again once they stop. */
  typed(): void;
  /** The user opened the list: of what the text leaves, or the `whole` one, with the focus at `focus`. */
  show(which: "typed" | "whole", focus: Exclude<DrawnFocus, "keep">): void;
  /** The list was closed: nothing still on its way opens it again. */
  dismiss(): void;
  /** The field is about something else, so what it had is of no use. */
  forget(): void;
  /** Says whether there is any suggestion at all, unless the field is about something else by then. */
  look(found: (any: boolean) => void): void;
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
  draw,
}: {
  text: () => string;
  source: (text: string) => readonly string[] | Promise<readonly string[]>;
  delay: number;
  draw: (suggestions: readonly string[], focus: DrawnFocus) => void;
}): SuggestionLookup {
  let held: readonly string[] = [];
  /** Tells the answer to the latest question from one that a later one overtook, or that is no longer wanted. */
  let latest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Tells what the field is about from what it was about before it forgot. */
  let subject = 0;

  function drop(): void {
    clearTimeout(timer);
    latest += 1;
  }

  function ask(whole: boolean, focus: DrawnFocus): void {
    drop();
    const question = latest;
    const answer = (found: readonly string[]): void => {
      if (question === latest) {
        held = found;
        draw(whole ? held : narrow(held, text()), focus);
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
      draw(narrow(held, text()), "none");
      if (delay === 0) {
        ask(false, "keep");
      } else {
        timer = setTimeout(() => ask(false, "keep"), delay);
      }
    },
    show: (which, focus) => ask(which === "whole", focus),
    dismiss: drop,
    forget() {
      drop();
      held = [];
      subject += 1;
    },
    look(found) {
      const about = subject;
      // One that cannot be read says nothing: the list may yet be read once it is opened.
      void Promise.resolve(source("")).then(
        (all) => about === subject && found(all.length > 0),
        () => {},
      );
    },
  };
}
