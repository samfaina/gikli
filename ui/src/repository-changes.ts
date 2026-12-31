// The changes the user chooses in the list of the Repository selector, as to add a Repository or take one out (#580). The list stays
// open, so several can be chosen faster than the core makes them: they are made one at a time, in order. With no DOM, as what
// happens depends on the order things end in, so the rules are tested on their own (ADR-0014).

export interface RepositoryChangesHost<Project> {
  /** Which Repositories wait changed. */
  waitingChanged(): void;
  /** The change on the Repository at `root` is made and left `project`. `comesIntoView` when the change added it, for the views to show it. */
  made(project: Project, root: string, comesIntoView: boolean): void;
  /** The change on the Repository at `root` failed, or could not be shown. */
  failed(error: unknown, root: string): void;
}

export interface RepositoryChanges<Project> {
  /** Makes a change on the Repository at `root` with `make`, once those chosen before are made. `adds` when it adds the Repository. */
  choose(root: string, adds: boolean, make: () => Promise<Project>): void;
  /** The user chose the Repository in view: those they added before no longer come into view, which would take them out of it. */
  viewChosen(): void;
  /** Whether the Repository at `root` has a change under way, or waiting for those before it. */
  waits(root: string): boolean;
}

export function createRepositoryChanges<Project>(host: RepositoryChangesHost<Project>): RepositoryChanges<Project> {
  const waiting = new Set<string>();
  /** How many times the user chose the Repository in view. */
  let timesChosen = 0;
  /** Ends once the last change chosen is made, or failed. It never rejects. */
  let last: Promise<void> = Promise.resolve();

  async function change(root: string, make: () => Promise<Project>, comesIntoView: () => boolean): Promise<void> {
    try {
      let project: Project;
      try {
        project = await make();
      } finally {
        waiting.delete(root);
        host.waitingChanged();
      }
      host.made(project, root, comesIntoView());
    } catch (error) {
      host.failed(error, root);
    }
  }

  return {
    choose(root, adds, make) {
      waiting.add(root);
      host.waitingChanged();
      const chosenBefore = timesChosen;
      last = last.then(() => change(root, make, () => adds && chosenBefore === timesChosen));
    },
    viewChosen() {
      timesChosen += 1;
    },
    waits: (root) => waiting.has(root),
  };
}
