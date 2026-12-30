// How the path of a file splits into its folders and its name, which a file row writes apart (file-row.ts), with no DOM so the rule is
// tested on its own (ADR-0014).

/** The path of a file as a row shows it: its folders, with the separator after each, and its name. Joined, they are the path shown. */
export interface PathParts {
  folders: string;
  name: string;
}

/**
 * The parts of `path`, relative to `folder` when a tree shows the file under it. A path that ends in `/`, as a folder git ignores
 * whole, has its last folder as its name, with that separator.
 */
export function splitPath(path: string, folder = ""): PathParts {
  const shown = folder === "" ? path : path.slice(folder.length + 1);
  const start = shown.lastIndexOf("/", shown.length - 2) + 1;
  return { folders: shown.slice(0, start), name: shown.slice(start) };
}

/**
 * The parts of the path of a Repository, as the system writes it, with `\` or `/`: its folders, and its name, which is the whole
 * of a root such as `C:\` or `/`.
 */
export function splitRepositoryPath(path: string): PathParts {
  // From before the last character, so that a separator that ends the path stays with the name.
  const before = path.slice(0, -1);
  const start = Math.max(before.lastIndexOf("/"), before.lastIndexOf("\\")) + 1;
  return { folders: path.slice(0, start), name: path.slice(start) };
}
