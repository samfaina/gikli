// What the band of a group of changes says of its files (Group headers in DESIGN.md), with no DOM, so the rule is tested on its
// own (ADR-0014).

import type { StringKey } from "./strings";

/** What a band says of how many files its group has. */
export interface GroupCount {
  key: StringKey;
  values: Record<string, string>;
  /** Whether the commit takes only some of them, which the band says loudly. */
  partly: boolean;
}

/** The count of a group of `files` files, `ticked` of them ticked for the commit, or null where the group has no boxes. */
export function groupCount(files: number, ticked: number | null): GroupCount {
  if (files === 0) {
    return { key: "groupNoFiles", values: {}, partly: false };
  }
  if (ticked !== null && ticked > 0 && ticked < files) {
    return { key: "groupTickedOfFiles", values: { ticked: String(ticked), count: String(files) }, partly: true };
  }
  return files === 1 ? { key: "changeCountOne", values: {}, partly: false } : { key: "changeCountMany", values: { count: String(files) }, partly: false };
}

/** The comment of a Changelist on the one line its band gives it, its line breaks as middle dots. */
export function commentLine(comment: string): string {
  return comment
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(" · ");
}
