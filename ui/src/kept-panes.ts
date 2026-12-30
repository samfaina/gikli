// Which side panes the user keeps, for every Project: the settings as this window knows them, so that a view draws them at once.
// The window takes them from the settings it reads as it starts, before any tab opens: nothing else changes them.

import { setSidePaneShown, type Settings, type SidePane } from "./core";

export type KeptPanes = Record<SidePane, boolean>;

let kept: KeptPanes = { branches: true, commitDetails: true, stashes: true };

/** The panes kept. */
export function keptPanes(): KeptPanes {
  return kept;
}

/** Takes the panes kept from the settings read as the window starts. */
export function takeKeptPanes(current: Settings): void {
  kept = {
    branches: current.showBranchesPane,
    commitDetails: current.showCommitDetailsPane,
    stashes: current.showStashesPane,
  };
}

/** Keeps `pane` shown or put away, at once here and then in the settings. Rejects with a failure from the core. */
export async function keepPane(pane: SidePane, shown: boolean): Promise<void> {
  kept = { ...kept, [pane]: shown };
  await setSidePaneShown(pane, shown);
}
