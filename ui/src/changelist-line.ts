// The Changelist line of the Changes view: each Changelist is a line in a lane colour, its files the stations along it.

import type { ChangeNode } from "./core";

/** How many lanes there are, `--lane-1` to `--lane-7`. */
const LANES = 7;

/** The lane of each Changelist by its identifier: the Active changelist takes the first, the others the next ones in their order. */
export function changelistLanes(changelists: { id: string; active: boolean }[]): Map<string, number> {
  const lanes = new Map<string, number>();
  let next = 0;
  for (const list of changelists) {
    if (list.active) {
      lanes.set(list.id, 1);
    } else {
      lanes.set(list.id, 2 + (next % (LANES - 1)));
      next += 1;
    }
  }
  return lanes;
}

/**
 * The rows, counted from 0 in the order they show with the rows of folders, of the first file of a group and of its last: its
 * line runs between their stations. Null for a group without files.
 */
export function stationRows(nodes: ChangeNode[]): { first: number; last: number } | null {
  let row = 0;
  let first: number | null = null;
  let last = 0;
  const walk = (level: ChangeNode[]): void => {
    for (const node of level) {
      if (node.kind === "folder") {
        row += 1;
        walk(node.children);
      } else {
        first ??= row;
        last = row;
        row += 1;
      }
    }
  };
  walk(nodes);
  return first === null ? null : { first, last };
}
