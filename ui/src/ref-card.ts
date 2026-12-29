// What the cards of the refs of a row of the Log say (#554), with no DOM, so the rule is tested on its own (ADR-0014):
// that of the count, with the refs the row leaves out, and that of a bullet. `log-summary.ts` draws them.

import type { RefKind } from "./core";
import type { ShownLabel } from "./log-labels";
import type { StringKey } from "./strings";

/** A text of a card: the string it reads from, and what fills it in. */
export interface CardWords {
  key: StringKey;
  values: Record<string, string>;
}

/** Refs of the card under a heading, or under none. */
export interface CardGroup {
  heading: StringKey | null;
  refs: ShownLabel[];
}

/** What the card of the count says: its title, its refs and, where it does not list them all, how many more there are. */
export interface CountCard {
  title: CardWords;
  groups: CardGroup[];
  more: CardWords | null;
}

/** The most refs the card of the count lists; the rest are in the commit's details. */
const CARD_REFS = 12;

/** The title of the card of the count, by the kind all its refs are of, for one of them and for more. */
const TITLES: Record<RefKind | "mixed", [one: StringKey, many: StringKey]> = {
  tag: ["logCardOneTag", "logCardTags"],
  local: ["logCardOneBranch", "logCardBranches"],
  remote: ["logCardOneRemoteBranch", "logCardRemoteBranches"],
  head: ["logCardOneRef", "logCardRefs"],
  mixed: ["logCardOneRef", "logCardRefs"],
};

/** The groups of the card of the count and their headings, in the order they show. A detached HEAD goes under none. */
const GROUPS: [kind: RefKind, heading: StringKey | null][] = [
  ["head", null],
  ["tag", "logCardTagsHeading"],
  ["local", "logCardBranchesHeading"],
  ["remote", "logCardRemoteBranchesHeading"],
];

/** What the card of the count says of the refs `left` out of a row, in the order of the row, listing `most` at most. */
export function countCard(left: ShownLabel[], most = CARD_REFS): CountCard {
  const kinds = new Set(left.map(({ label }) => label.kind));
  const [one, many] = TITLES[kinds.size === 1 ? left[0]!.label.kind : "mixed"];
  const listed = left.slice(0, most);
  const groups =
    kinds.size === 1
      ? [{ heading: null, refs: listed }]
      : GROUPS.map(([kind, heading]) => ({ heading, refs: listed.filter(({ label }) => label.kind === kind) })).filter(({ refs }) => refs.length > 0);
  const unlisted = left.length - listed.length;
  return {
    title: { key: left.length === 1 ? one : many, values: { count: String(left.length) } },
    groups,
    more: unlisted === 0 ? null : { key: "logCardAndMore", values: { count: String(unlisted) } },
  };
}

/** What the card of a bullet says under it: what its ref is, whether HEAD is on it, and the remote branch in it. */
export function bulletNote({ label, head, upstream }: ShownLabel): CardWords[] {
  const said = (key: StringKey, values: Record<string, string> = {}): CardWords => ({ key, values });
  const kindKeys = { local: "logCardBranch", remote: "logCardRemoteBranch", tag: "logCardTag" } as const;
  return [
    ...(label.kind === "head" ? [] : [said(kindKeys[label.kind])]),
    ...(head ? [said("logCardHeadIsHere")] : []),
    ...(upstream === null ? [] : [said("logCardAlso", { upstream })]),
  ];
}
