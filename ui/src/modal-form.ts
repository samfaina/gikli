// Where a form in a modal dialog starts, and when Ctrl+Enter (Cmd+Enter on a Mac) runs its primary action. The modal dialog
// reads its form off the page; this decides from what it read, with no DOM, so the rules are tested on their own (ADR-0014).

/** A field of a form in a modal dialog, as where the form starts depends on it. */
export interface FormField {
  /** Whether the user can reach it: it shows and is not disabled. */
  reachable: boolean;
  /** Whether saving needs it filled, as its `aria-required` says. */
  required: boolean;
  empty: boolean;
  /** Whether the form marks it, with `autofocus`, as the one the user fills first. */
  autofocus: boolean;
}

/**
 * The field a form starts on, by its place among `fields`: the first the user can reach that is empty and that saving needs,
 * or else the first the user can reach that the form marks to start on, or else the first the user can reach. Null when there
 * is none, and the dialog starts on its safest action.
 */
export function startingField(fields: readonly FormField[]): number | null {
  const needed = fields.findIndex(({ reachable, required, empty }) => reachable && required && empty);
  if (needed !== -1) {
    return needed;
  }
  const marked = fields.findIndex(({ reachable, autofocus }) => reachable && autofocus);
  if (marked !== -1) {
    return marked;
  }
  const first = fields.findIndex(({ reachable }) => reachable);
  return first === -1 ? null : first;
}

/**
 * What a form selects in the text of the field it starts on: all of a single-line one, which the user types anew, and nothing
 * of a multi-line one, with the caret at the end, so that the first key adds to the text and does not replace it.
 */
export function startingSelection({ multiline }: { multiline: boolean }): "all" | "end" {
  return multiline ? "end" : "all";
}

/** The primary action of a form in a modal dialog, as Ctrl+Enter depends on it. */
export interface PrimaryAction {
  shown: boolean;
  /** Whether it is a danger action, as Rollback, which the user has to reach on purpose. */
  danger: boolean;
  enabled: boolean;
}

/**
 * Whether Ctrl+Enter is the shortcut of `primary`, which then says so: a primary action that shows and is no danger action.
 * `primary` is null when the dialog holds no form with a primary action, as a question with only buttons.
 */
export function takesShortcut(primary: PrimaryAction | null): boolean {
  return primary !== null && primary.shown && !primary.danger;
}

/**
 * Whether a Ctrl+Enter runs `primary` now: one it is the shortcut of, while it is enabled, so nothing happens during a save,
 * and once for a held key, not on its `repeat`s.
 */
export function shortcutRuns(primary: PrimaryAction | null, repeat: boolean): boolean {
  return primary !== null && takesShortcut(primary) && primary.enabled && !repeat;
}
