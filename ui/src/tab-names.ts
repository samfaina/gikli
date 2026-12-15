// How the open tabs are named: each after the folder of what it shows, with as much of the path as tells it apart from the other
// open tabs. It works on the folders alone, with no DOM, so the rule is tested on its own (ADR-0014).

/**
 * The name of a tab, in the parts it narrows by: the parent folders, which end in an ellipsis when the name does not fit, and the
 * folder name, which stays whole. A tab named by its folder name alone has no parent folders and no separator.
 */
export interface DisplayName {
  /** The folders before the folder name, as the path writes them: `work`, or `C:` for `C:\gikli`. Empty when none is added. */
  parent: string;
  /** What joins the parent folders to the folder name, as the path writes it. Empty when no parent folder is added. */
  separator: string;
  /** The last folder of the path. */
  folder: string;
}

/** The whole name, as the tab and the window title show it: `work\gikli`, or `gikli`. */
export function displayText({ parent, separator, folder }: DisplayName): string {
  return parent + separator + folder;
}

/** A folder of a path, and where it starts in it. */
interface Piece {
  text: string;
  start: number;
}

/** The folders of `path`, in order, with no root and no empty piece. */
function pieces(path: string): Piece[] {
  return [...path.matchAll(/[^\\/]+/g)].map((found) => ({ text: found[0], start: found.index }));
}

/** Whether the folders `longer` end with all of `tail`, each compared exactly as written. */
function endsWith(longer: readonly Piece[], tail: readonly Piece[]): boolean {
  return longer.length >= tail.length && tail.every((piece, index) => piece.text === longer[longer.length - tail.length + index]!.text);
}

/** Whether two paths name the same folders in the same order. */
function sameFolders(a: readonly Piece[], b: readonly Piece[]): boolean {
  return a.length === b.length && endsWith(a, b);
}

/**
 * The name of each of `folders`, the folders of the open tabs, in the same order. A folder whose name no other shares is named by
 * it alone. One whose name another shares is named by the shortest tail of its path that no other folder's path ends with: its
 * parent folder is added, then the next one up, and so on, each folder taking only what it needs. When no folder is left to add, it
 * is named by its path up to its root. The folders are joined as the path joins them, so the name reads as the path does in the
 * tooltip. Folder names are compared exactly as written, case included, and a folder open twice is not told apart from itself.
 */
export function displayNames(folders: readonly string[]): DisplayName[] {
  const all = folders.map(pieces);
  return folders.map((path, index) => {
    const mine = all[index]!;
    const others = all.filter((other, at) => at !== index && !sameFolders(other, mine));
    const last = mine[mine.length - 1];
    if (last === undefined) {
      // No folder at all, as for a root alone: nothing to cut.
      return { parent: "", separator: "", folder: path };
    }
    // How many folders from the end the name takes: the fewest that no other path ends with.
    let taken = 1;
    while (taken < mine.length && others.some((other) => endsWith(other, mine.slice(mine.length - taken)))) {
      taken += 1;
    }
    const runsOut = others.some((other) => endsWith(other, mine.slice(mine.length - taken)));
    // Nothing to join the folder name to: no parent folder to add, and no root before it.
    if ((taken === 1 && !runsOut) || last.start === 0) {
      return { parent: "", separator: "", folder: last.text };
    }
    // Up to the root when the folders ran out and the name is still shared.
    const start = runsOut ? 0 : mine[mine.length - taken]!.start;
    const separatorAt = last.start - 1;
    return { parent: path.slice(start, separatorAt), separator: path.charAt(separatorAt), folder: last.text };
  });
}
