// Which folder the title of a Prompt names, so the user knows which of their Projects waits for the answer, whatever tab is in
// view. The window gives what its tabs show; this decides with no DOM, so the rule is tested on its own (ADR-0014).

import type { PromptSource } from "./core";

/** An open Project tab, as far as naming a Prompt goes: the Project's folder, and whether it shows a Repository. */
export interface ShownProject {
  folder: string;
  shows(root: string): boolean;
}

/** The folder the title of a Prompt from `source` names. */
export function promptFolder(source: PromptSource, inView: ShownProject | null, open: readonly ShownProject[]): string {
  if (source.kind === "clone") {
    return source.folder;
  }
  const { root } = source.repository;
  const showing = inView?.shows(root) ? inView : open.find((project) => project.shows(root));
  return showing?.folder ?? root;
}
