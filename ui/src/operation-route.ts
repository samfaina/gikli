// Which stations the route of an Operation in progress draws, with no DOM, so the rule is tested on its own (ADR-0014): one for each
// commit, in the room of 12 at most. `operation-banner.ts` draws them.

import type { OperationStep } from "./core";

/** What the route draws, from its first commit to its last: the station of a commit, or a stretch that leaves out `commits` of them. */
export type RouteStop =
  | { kind: "station"; state: "done" | "stopped" | "left" }
  | { kind: "stretch"; done: boolean; commits: number };

/** The most stops a route has: past as many commits it leaves some out. */
const ROOM = 12;

/** How many stations it draws around the one it stopped at, itself included, with the first, the last and a stretch at each side. */
const AROUND = ROOM - 4;

/** How many of those come before the one it stopped at. */
const BEFORE = 3;

/**
 * The stops of a route of `total` commits stopped at the commit `number`, counted from 1. Past 12 commits it draws the first, the last
 * and those around where it stopped, and always takes the room of 12. A `number` out of the route gives none.
 */
export function routeStops({ number, total }: OperationStep): RouteStop[] {
  if (number < 1 || number > total) {
    return [];
  }
  const stations = (from: number, to: number): RouteStop[] =>
    Array.from({ length: to - from + 1 }, (_, place) => {
      const commit = from + place;
      return { kind: "station", state: commit < number ? "done" : commit === number ? "stopped" : "left" };
    });
  if (total <= ROOM) {
    return stations(1, total);
  }
  const from = number - BEFORE;
  const to = from + AROUND - 1;
  // A stretch takes the room of a station, so it leaves out two commits or more: with fewer, the route draws them all up to that end.
  if (from < 4) {
    return [...stations(1, ROOM - 2), { kind: "stretch", done: false, commits: total - ROOM + 1 }, ...stations(total, total)];
  }
  if (to > total - 3) {
    return [...stations(1, 1), { kind: "stretch", done: true, commits: total - ROOM + 1 }, ...stations(total - ROOM + 3, total)];
  }
  return [
    ...stations(1, 1),
    { kind: "stretch", done: true, commits: from - 2 },
    ...stations(from, to),
    { kind: "stretch", done: false, commits: total - 1 - to },
    ...stations(total, total),
  ];
}
