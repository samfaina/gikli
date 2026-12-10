// Which files a commit from the Changes view takes: those ticked in the rows of its Changelists and its Unversioned Files, as
// in JetBrains IDEs. The Active changelist is ticked to begin with, what comes into it is ticked and what leaves it is not.

import type { ChangeSet } from "./core";

/** Whether the files of a group, a folder or a Changelist, are all ticked, some of them or none. */
export type TickState = "all" | "some" | "none";

export interface CommitTicks {
  /** The changes were read again and are now `changeSet`. */
  drawn(changeSet: ChangeSet): void;
  /** Ticks the files at `paths`, or unticks them. */
  set(paths: string[], ticked: boolean): void;
  /** Ticks the files at `paths` that are listed, and only those, as a revert in progress does with the files it changed. */
  only(paths: string[]): void;
  has(path: string): boolean;
  /** The ticked paths, in order. */
  paths(): string[];
  stateOf(paths: string[]): TickState;
}

export function createCommitTicks(): CommitTicks {
  let ticked = new Set<string>();
  /** The files of the Active changelist the last time, so that one the user unticked is told from one that just came in. */
  let shownActivePaths = new Set<string>();
  /** The Active changelist the ticks started from. */
  let activeId: string | null = null;
  /** The files that can be ticked: those of the Changelists and the Unversioned Files. */
  let listed = new Set<string>();

  const set = (paths: string[], tick: boolean): void => {
    for (const path of paths) {
      if (tick) {
        ticked.add(path);
      } else {
        ticked.delete(path);
      }
    }
  };

  return {
    drawn: (changeSet) => {
      const active = changeSet.changelists.find((list) => list.active);
      const activePaths = new Set((active?.group.changes ?? []).map((change) => change.path));
      listed = new Set(
        [...changeSet.changelists.flatMap((list) => list.group.changes), ...changeSet.unversionedFiles.changes].map((change) => change.path),
      );
      if (active !== undefined && active.id !== activeId) {
        activeId = active.id;
        ticked = new Set(activePaths);
      } else {
        set([...activePaths].filter((path) => !shownActivePaths.has(path)), true);
        set([...shownActivePaths].filter((path) => !activePaths.has(path)), false);
        ticked = new Set([...ticked].filter((path) => listed.has(path)));
      }
      shownActivePaths = activePaths;
    },
    set,
    only: (paths) => {
      ticked = new Set(paths.filter((path) => listed.has(path)));
    },
    has: (path) => ticked.has(path),
    paths: () => [...ticked].sort(),
    stateOf: (paths) => {
      const count = paths.filter((path) => ticked.has(path)).length;
      return count === 0 ? "none" : count === paths.length ? "all" : "some";
    },
  };
}
