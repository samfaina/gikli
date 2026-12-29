// Which directories of the Branches pane the user closed, so that the pane draws them closed again (#487). The Log of a
// Project tab keeps them while the tab is open; this holds them, with no DOM, so the rules are tested on their own
// (ADR-0014).

/** The group a directory of branches is in: tags are listed by the Branch selector alone. */
export type BranchGroup = "local" | "remote" | "tags";

/** The directories of one group of one Repository: those the user closed, and every other one, as one that is new, open. */
export interface ClosedDirectories {
  /** Whether the directory at `path` is closed. */
  isClosed(path: string): boolean;
  /** The user left the directory at `path` closed, or open. */
  set(path: string, closed: boolean): void;
  /** Opens every directory the branch called `name` is in. */
  openTo(name: string): void;
  /**
   * Forgets the directories that none of `branches`, the whole names of every branch of the group, is in: one that a new
   * branch appears in again is a new one, and open.
   */
  forgetEmpty(branches: string[]): void;
}

/**
 * Keeps the closed directories, and gives those of `group` of the Repository at `repository`. The local and the remote ones
 * are told apart, also at the same path, and so are those of two Repositories.
 */
export function createClosedDirectories(): (repository: string, group: BranchGroup) => ClosedDirectories {
  /** The paths of the closed directories of each group of each Repository. */
  const closedOnes = new Map<string, Set<string>>();
  return (repository, group) => {
    const key = JSON.stringify([repository, group]);
    const paths = closedOnes.get(key) ?? new Set<string>();
    closedOnes.set(key, paths);
    return {
      isClosed: (path) => paths.has(path),
      set: (path, closed) => {
        if (closed) {
          paths.add(path);
        } else {
          paths.delete(path);
        }
      },
      openTo: (name) => {
        for (const path of paths) {
          if (name.startsWith(`${path}/`)) {
            paths.delete(path);
          }
        }
      },
      forgetEmpty: (branches) => {
        for (const path of paths) {
          if (!branches.some((name) => name.startsWith(`${path}/`))) {
            paths.delete(path);
          }
        }
      },
    };
  };
}

/**
 * The directories of the pane, with those of a search laid over them: a search has every one open, those the user closed too,
 * and keeps what the user opens or closes meanwhile until it ends, when `kept` shows again as it was.
 */
export interface PaneDirectories {
  /** Those of `group` of the Repository at `repository`: while the pane lists what a `search` found, the search's own. */
  of(repository: string, group: BranchGroup, search: boolean): ClosedDirectories;
  /** The search was emptied: the next one starts with every directory open again. */
  searchEnded(): void;
  /** {@link ClosedDirectories.forgetEmpty} of those kept, with `branches`, every branch of the group. */
  forgetEmpty(repository: string, group: BranchGroup, branches: string[]): void;
}

export function createPaneDirectories(kept: ReturnType<typeof createClosedDirectories>): PaneDirectories {
  let searched = createClosedDirectories();
  return {
    of: (repository, group, search) => (search ? searched : kept)(repository, group),
    searchEnded: () => {
      searched = createClosedDirectories();
    },
    forgetEmpty: (repository, group, branches) => kept(repository, group).forgetEmpty(branches),
  };
}
