// What a list or a card with nothing to show says: a fact, and under it, where it helps, a hint with the cause or what to do. With no
// DOM, so that which words go where is tested on its own (ADR-0014). `empty-state.ts` draws it; DESIGN.md (Empty states) says how the
// words are chosen.

import type { CurrentBranch, LogFilter, PushTarget, StashUnavailable } from "./core";
import type { IconName } from "./icons";
import type { ProjectOption } from "./operation-log-filter";
import type { StringKey } from "./strings";

/** What an empty list or card says. */
export interface EmptyState {
  fact: EmptyText;
  hint: EmptyText | null;
}

/** A sentence of an empty state: a string, and what fills it in. */
export interface EmptyText {
  key: StringKey;
  /** The names it carries, by placeholder: a branch, a search, a Project. */
  values?: Record<string, string>;
  /** Those of the values that are paths, which wrap as The Path Rule says. */
  paths?: readonly string[];
  /** The action of the view that `{action}` names, with the icon the header draws it with. */
  action?: { icon: IconName; label: StringKey };
}

/** A part of a sentence as it is drawn: its own words, a name it carries, or an action after its icon. */
export type TextPiece =
  | { kind: "text"; text: string }
  | { kind: "name"; text: string; path: boolean }
  | { kind: "action"; text: string; icon: IconName };

/** A placeholder of a string, with the quotes around it, which are part of the name. */
const PLACEHOLDER = /(“?)\{(\w+)\}(”?)/g;

/** `text` in parts, with `look` to read a string by its key. */
export function textPieces({ key, values = {}, paths = [], action }: EmptyText, look: (key: StringKey) => string): TextPiece[] {
  const template = look(key);
  const pieces: TextPiece[] = [];
  let done = 0;
  const keep = (to: number): void => {
    if (to > done) {
      pieces.push({ kind: "text", text: template.slice(done, to) });
    }
  };
  for (const found of template.matchAll(PLACEHOLDER)) {
    const [whole, open, name, close] = found;
    keep(found.index);
    done = found.index + whole.length;
    if (name === "action" && action !== undefined) {
      pieces.push({ kind: "action", text: look(action.label), icon: action.icon });
    } else {
      const value = values[name!] ?? "";
      pieces.push({ kind: "name", text: `${open}${value}${close}`, path: paths.includes(value) });
    }
  }
  keep(template.length);
  return pieces;
}

/** The Log, read with `filter` to its end, with no commit to list. A branch alone always has a commit. */
export function logEmpty(filter: Pick<LogFilter, "branches" | "text">): EmptyState {
  if (filter.text === null) {
    return { fact: { key: "logEmpty" }, hint: { key: "logEmptyHint" } };
  }
  const search = filter.text.text;
  const branch = filter.branches[0]?.name;
  return branch === undefined
    ? { fact: { key: "logNoMatches", values: { search } }, hint: { key: "logNoMatchesHint" } }
    : { fact: { key: "logNoMatchesOf", values: { branch, search } }, hint: { key: "logNoMatchesOfHint" } };
}

/** The details of the Log with no commit selected: to select one is something to do only while the Log lists some. */
export function logUnselected(listed: boolean): EmptyState {
  return { fact: { key: "logUnselected" }, hint: listed ? { key: "logUnselectedHint" } : null };
}

/** The Branch selector with nothing that `search` finds, tags among it when it `showsTags`, or with nothing at all. */
export function branchesEmpty(search: string, showsTags: boolean, current: CurrentBranch): EmptyState {
  // The core ignores the spaces around a search.
  const searched = search.trim();
  if (searched === "") {
    return {
      fact: { key: "branchesNone" },
      hint: current.kind === "branch" ? { key: "branchesNoneHint", values: { current: current.name } } : null,
    };
  }
  const values = { search: searched };
  return showsTags
    ? { fact: { key: "branchesNoMatches", values }, hint: { key: "branchesNoMatchesHint" } }
    : { fact: { key: "branchesNoMatchesTagsOff", values }, hint: { key: "branchesNoMatchesTagsOffHint" } };
}

/** The Branches pane with nothing that `search` finds. It lists no tag, so it says nothing of Show tags. */
export function paneEmpty(search: string): EmptyState {
  return { fact: { key: "branchesNoMatchesTagsOff", values: { search: search.trim() } }, hint: { key: "branchesNoMatchesHint" } };
}

/** Push of `branch` to `to` with no commit to send, where the push creates `to` when it is a `newBranch`. */
export function pushEmpty(branch: string, to: PushTarget, newBranch: boolean): EmptyState {
  const target = `${to.remote}/${to.branch}`;
  return newBranch
    ? { fact: { key: "pushNothingNew" }, hint: { key: "pushNothingNewHint", values: { target } } }
    : { fact: { key: "pushNothing" }, hint: { key: "pushNothingHint", values: { target, branch } } };
}

/** What the Stashes say of a Repository that cannot stash. */
const STASHES_UNAVAILABLE: Record<StashUnavailable, EmptyState> = {
  noCommits: { fact: { key: "stashesNoCommits" }, hint: { key: "stashesNoCommitsHint" } },
};

/** The Stashes with none, of a Repository that cannot stash for the reason `unavailable`, or that can when it is null. */
export function stashesEmpty(unavailable: StashUnavailable | null): EmptyState {
  return unavailable === null
    ? { fact: { key: "stashesEmpty" }, hint: { key: "stashesEmptyHint", action: { icon: "archive", label: "stashOpen" } } }
    : STASHES_UNAVAILABLE[unavailable];
}

/** The Operation Log with no entry, of the Project it is narrowed to, or of any when it is null. */
export function operationLogEmpty(project: ProjectOption | null): EmptyState {
  if (project === null) {
    return { fact: { key: "operationLogEmpty" }, hint: { key: "operationLogEmptyHint" } };
  }
  const { folder, label } = project;
  return {
    fact: { key: "operationLogEmptyFor", values: { project: label }, paths: label === folder ? [folder] : [] },
    hint: { key: "operationLogEmptyForHint" },
  };
}

/** The history of a file with no revision on `branch`, a branch or tag, or on the current branch when it is null. */
export function fileHistoryEmpty(branch: string | null): EmptyState {
  return {
    fact: branch === null ? { key: "fileHistoryEmpty" } : { key: "fileHistoryEmptyOf", values: { branch } },
    hint: { key: "fileHistoryEmptyHint" },
  };
}

/** Delete Branches with no branch but the one HEAD is on, if any. */
export function deleteBranchesEmpty(current: CurrentBranch): EmptyState {
  return {
    fact: { key: "deleteBranchesNone" },
    hint: current.kind === "branch" ? { key: "deleteBranchesNoneHint", values: { current: current.name } } : null,
  };
}

/** Changes, in either mode, of a Repository with none. */
export const NO_CHANGES: EmptyState = { fact: { key: "noChanges" }, hint: { key: "noChangesHint" } };

/** A view of a Project with no Repository added. */
export const NO_REPOSITORY: EmptyState = { fact: { key: "noRepository" }, hint: { key: "noRepositoryHint" } };

/** Pull in a Repository with no remote. */
export const NO_REMOTE_TO_PULL: EmptyState = {
  fact: { key: "pullNoRemote" },
  hint: { key: "pullNoRemoteHint", action: { icon: "arrow-up-from-line", label: "pushOpen" } },
};
