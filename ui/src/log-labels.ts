// The bullets of a commit's references in the Log, in the order they show: HEAD's first, then one tag, the local branches,
// the remote ones and the other tags. HEAD on a branch is no bullet of its own: it folds into the bullet of that branch. So
// does a remote branch into that of the local branch whose upstream it is. This decides which bullets there are, with no
// DOM, so it is tested on its own (ADR-0014); the Log draws them.

import type { CurrentBranch, RefLabel } from "./core";

/** A bullet of a commit: its reference, whether HEAD is on it, and the remote branch that shows in it. */
export interface ShownLabel {
  label: RefLabel;
  head: boolean;
  /** The upstream of a local branch, when it is on the same commit and has no bullet of its own. */
  upstream: string | null;
}

/**
 * The bullets of a commit whose references are `labels`, in the order the core gives them, with HEAD on `current`. Each
 * remote branch `upstreams` names, by its local branch, shows in the bullet of that branch.
 */
export function shownLabels(labels: RefLabel[], current: CurrentBranch | null, upstreams: Record<string, string> = {}): ShownLabel[] {
  const detached = labels.find((label) => label.kind === "head");
  const checkedOut = labels.find((label) => label.kind === "local" && current?.kind === "branch" && label.name === current.name);
  const head = detached === undefined ? undefined : (checkedOut ?? detached);
  const folded = new Set(Object.values(upstreams));
  const [tag, ...otherTags] = labels.filter((label) => label.kind === "tag");
  return [
    head,
    tag,
    ...labels.filter((label) => label.kind === "local" && label !== head),
    ...labels.filter((label) => label.kind === "remote" && !folded.has(label.name)),
    ...otherTags,
  ]
    .filter((label) => label !== undefined)
    .map((label) => ({
      label,
      head: label === head,
      upstream: (label.kind === "local" ? upstreams[label.name] : undefined) ?? null,
    }));
}

/** The tag a row draws beside HEAD's bullet while it has room for it, of the bullets `refs` of its commit, or null. */
export function tagBesideHead([first, second]: ShownLabel[]): ShownLabel | null {
  return first?.head === true && second?.label.kind === "tag" ? second : null;
}
