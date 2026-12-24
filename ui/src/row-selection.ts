// Which rows of the changes view are selected, which the view draws and this decides, with no DOM, so the rules are tested on
// their own (ADR-0014).

/** The groups of rows the user can select in: rows of different groups have different actions, so they are never selected together. */
export type RowGroup = "conflicts" | "changelist" | "staged" | "unstaged" | "unversioned" | "ignored";

/** The keys held in a click: Shift for a range, Ctrl (Cmd on macOS) to add or remove a row. */
export interface SelectionKeys {
  range: boolean;
  toggle: boolean;
}

export interface RowSelection {
  /** The row of the file at `path` in `group` was clicked. */
  click(group: RowGroup, path: string, keys: SelectionKeys): void;
  /** A menu or a drag starts on a row: it acts on the selection, or on the row alone when it is outside the selection. */
  include(group: RowGroup, path: string): void;
  /** The rows were drawn again: what is no longer in the group of the selection leaves it. */
  drawn(): void;
  /** The group the selected rows are in. */
  group(): RowGroup;
  has(group: RowGroup, path: string): boolean;
  /** The selected paths, in the order they were selected. */
  paths(): string[];
  /**
   * The main one of the selected rows, or null when none is selected: the row a Shift+click extends the selection from while it is
   * selected, or else the last of those still selected.
   */
  lead(): string | null;
}

/** A selection over the rows of the view, where `rowsOf` answers the paths a group shows now, in its order. */
export function createRowSelection(rowsOf: (group: RowGroup) => string[]): RowSelection {
  let selected = new Set<string>();
  let selectedGroup: RowGroup = "changelist";
  /** The row a Shift+click extends the selection from. */
  let anchor: string | null = null;
  const has = (group: RowGroup, path: string): boolean => group === selectedGroup && selected.has(path);
  const selectOnly = (group: RowGroup, path: string): void => {
    selected = new Set([path]);
    selectedGroup = group;
    anchor = path;
  };
  return {
    click: (group, path, keys) => {
      if (group === selectedGroup && keys.range && anchor !== null) {
        const paths = rowsOf(group);
        const from = paths.indexOf(anchor);
        const to = paths.indexOf(path);
        selected = new Set(from === -1 ? [path] : paths.slice(Math.min(from, to), Math.max(from, to) + 1));
        anchor = from === -1 ? path : anchor;
      } else if (group === selectedGroup && keys.toggle) {
        if (!selected.delete(path)) {
          selected.add(path);
        }
        anchor = path;
      } else {
        selectOnly(group, path);
      }
    },
    include: (group, path) => {
      if (!has(group, path)) {
        selectOnly(group, path);
      }
    },
    drawn: () => {
      const shown = new Set(rowsOf(selectedGroup));
      selected = new Set([...selected].filter((path) => shown.has(path)));
    },
    group: () => selectedGroup,
    has,
    paths: () => [...selected],
    lead: () => (anchor !== null && selected.has(anchor) ? anchor : ([...selected].at(-1) ?? null)),
  };
}
