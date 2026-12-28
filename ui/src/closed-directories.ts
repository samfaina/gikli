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
