// Where the focus goes in the list of the Repository selector once its rows changed, as after a Repository is added, ignored or
// taken out with the list open (#580). The selector draws the rows and this decides, with no DOM, so the rules are tested on
// their own (ADR-0014).

/** A row of the list: the group it is in, its Repository and its buttons, by what each does, in their order. */
export interface ChoiceRow {
  group: string;
  root: string;
  actions: readonly string[];
}

/** A button of the list: the one that does `action` in the row of the Repository at `root` in `group`. */
export interface ChoicePlace {
  group: string;
  root: string;
  action: string;
}

/**
 * The button that takes the focus once the rows went from `before` to `after`, when `was` had it: the same one while its row is in
 * its group; else the same one of the row now in its place, or of the last of the group; else the first of the list. A row without
 * the same button gives its first one. Null when the list has none.
 */
export function focusAfter(was: ChoicePlace, before: readonly ChoiceRow[], after: readonly ChoiceRow[]): ChoicePlace | null {
  const group = after.filter((row) => row.group === was.group);
  const place = before.filter((row) => row.group === was.group).findIndex((row) => row.root === was.root);
  const row = group.find((found) => found.root === was.root) ?? group[Math.min(Math.max(place, 0), group.length - 1)];
  if (row !== undefined && row.actions.includes(was.action)) {
    return { group: row.group, root: row.root, action: was.action };
  }
  const first = row ?? after[0];
  const action = first?.actions[0];
  return first === undefined || action === undefined ? null : { group: first.group, root: first.root, action };
}
