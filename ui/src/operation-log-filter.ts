// Which entries of the Operation Log belong to a Project, and how the select of the Operation Log offers the open Projects. It works
// on paths alone, with no DOM, so the rules are tested on their own (ADR-0014). The log is gikli's: an entry carries no Project, and
// the window decides from the paths it has.

/** What the filter needs to know of an open Project: its folder, and the root of each Repository registered in it. */
export interface FilterProject {
  /** The folder of the Project. */
  folder: string;
  /** The roots of its registered Repositories, those still valid and those no longer valid. */
  roots: readonly string[];
}

/** The folders of `path`, with no empty piece, as a Windows path (a drive, or a backslash) compares them or as any other does. */
function components(path: string): string[] {
  const pieces = path.split(/[\\/]+/).filter((piece) => piece !== "");
  return /^[A-Za-z]:|\\/.test(path) ? pieces.map((piece) => piece.toLowerCase()) : pieces;
}

/** Whether `path` is `folder` or inside it, compared as whole folders: `C:\a\bc` is not inside `C:\a\b`. */
function isInside(path: string, folder: string): boolean {
  const inner = components(path);
  const outer = components(folder);
  return outer.length > 0 && inner.length >= outer.length && outer.every((piece, index) => piece === inner[index]);
}

/**
 * Whether an entry run in `entryFolder` belongs to `project`: that folder is the Project's folder, or a Repository root of it, or
 * inside either. A Project opened in a subfolder of a repository has that Repository's root above its folder, so the commands run
 * there belong to it too. An entry can belong to several Projects, as two tabs that share a Repository.
 */
export function belongsToProject(entryFolder: string, project: FilterProject): boolean {
  return [project.folder, ...project.roots].some((folder) => isInside(entryFolder, folder));
}

/** One Project the select offers. */
export interface ProjectOption {
  folder: string;
  /** What the option says: the folder name, or the whole path when another open Project shares the name. */
  label: string;
}

/** The last folder of `path`, or the path when it has none. */
function folderNameOf(path: string): string {
  return path.split(/[\\/]/).filter((piece) => piece !== "").pop() ?? path;
}

/**
 * The options for the open Projects at `folders`, in the same order: each named by its folder name, as its tab says it, and by its
 * whole path when another of them has the same name (compared exactly as written, case included).
 */
export function projectOptions(folders: readonly string[]): ProjectOption[] {
  const names = folders.map(folderNameOf);
  return folders.map((folder, index) => ({
    folder,
    label: names.filter((name) => name === names[index]).length > 1 ? folder : names[index]!,
  }));
}
