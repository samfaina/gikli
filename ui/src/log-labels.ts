// The bullets the Log shows on a commit for its references. HEAD on a branch is no bullet of its own: it folds into the
// bullet of that branch, which comes first. This decides which bullets show, with no DOM, so it is tested on its own
// (ADR-0014); the Log draws them.

import type { CurrentBranch, RefLabel } from "./core";

/** A bullet of a commit: its reference, and whether HEAD is on it. */
export interface ShownLabel {
  label: RefLabel;
  head: boolean;
}

/** The bullets of a commit whose references are `labels`, in the order the core gives them, with HEAD on `current`. */
export function shownLabels(labels: RefLabel[], current: CurrentBranch | null): ShownLabel[] {
  const onHead = labels.some((label) => label.kind === "head");
  const branch = labels.find((label) => label.kind === "local" && current?.kind === "branch" && label.name === current.name);
  if (!onHead || branch === undefined) {
    return labels.map((label) => ({ label, head: label.kind === "head" }));
  }
  return [
    { label: branch, head: true },
    ...labels.filter((label) => label !== branch && label.kind !== "head").map((label) => ({ label, head: false })),
  ];
}
