// Tests of what the cards of the refs of a row of the Log say (#554): that of the count, and that of a bullet.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { RefKind } from "./core.ts";
import type { ShownLabel } from "./log-labels.ts";
import { bulletNote, countCard } from "./ref-card.ts";

const ref = (name: string, kind: RefKind, more: Partial<ShownLabel> = {}): ShownLabel => ({ label: { name, kind }, head: false, upstream: null, ...more });
const local = (name: string, more: Partial<ShownLabel> = {}): ShownLabel => ref(name, "local", more);
const remote = (name: string): ShownLabel => ref(name, "remote");
const tag = (name: string): ShownLabel => ref(name, "tag");

describe("the card of the count", () => {
  it("says how many refs are left out, of several kinds", () => {
    assert.deepEqual(countCard([local("main"), tag("v1"), remote("origin/next")]).title, { key: "logCardRefs", values: { count: "3" } });
  });

  it("names the kind in the title when all are of one", () => {
    assert.deepEqual(countCard([tag("v1"), tag("v2")]).title, { key: "logCardTags", values: { count: "2" } });
    assert.deepEqual(countCard([local("a"), local("b")]).title, { key: "logCardBranches", values: { count: "2" } });
    assert.deepEqual(countCard([remote("origin/a"), remote("origin/b")]).title, { key: "logCardRemoteBranches", values: { count: "2" } });
  });

  it("says one of them in the singular", () => {
    assert.equal(countCard([tag("v1")]).title.key, "logCardOneTag");
    assert.equal(countCard([local("a")]).title.key, "logCardOneBranch");
    assert.equal(countCard([remote("origin/a")]).title.key, "logCardOneRemoteBranch");
    // A detached HEAD the row has no room to draw is of none of the three kinds.
    assert.equal(countCard([ref("HEAD", "head", { head: true })]).title.key, "logCardOneRef");
  });

  /** The groups of the card of `left`, each as its heading and the names under it. */
  const groupsOf = (left: ShownLabel[]) => countCard(left).groups.map(({ heading, refs }) => [heading, refs.map((shown) => shown.label.name)]);

  it("groups several kinds under tags, branches and remote branches, in this order", () => {
    // The order of a row: a tag, the local branches, the remote ones and the other tags.
    const left = [tag("v2"), local("main"), local("next"), remote("origin/trial"), tag("v1")];

    assert.deepEqual(groupsOf(left), [
      ["logCardTagsHeading", ["v2", "v1"]],
      ["logCardBranchesHeading", ["main", "next"]],
      ["logCardRemoteBranchesHeading", ["origin/trial"]],
    ]);
  });

  it("leaves out the groups with no refs", () => {
    assert.deepEqual(groupsOf([local("main"), remote("origin/next")]), [
      ["logCardBranchesHeading", ["main"]],
      ["logCardRemoteBranchesHeading", ["origin/next"]],
    ]);
  });

  it("has no groups for refs of a single kind", () => {
    assert.deepEqual(groupsOf([tag("v2"), tag("v1")]), [[null, ["v2", "v1"]]]);
  });

  it("puts a detached HEAD the row has no room to draw first, in no group", () => {
    assert.deepEqual(groupsOf([ref("HEAD", "head", { head: true }), tag("v1")]), [
      [null, ["HEAD"]],
      ["logCardTagsHeading", ["v1"]],
    ]);
  });

  const tags = (count: number): ShownLabel[] => Array.from({ length: count }, (_, at) => tag(`v${count - at}`));

  it("lists 12 refs at most, the first of the row, and says how many more there are", () => {
    const card = countCard(tags(39));

    assert.deepEqual(card.groups.map(({ refs }) => refs.map((shown) => shown.label.name)), [
      ["v39", "v38", "v37", "v36", "v35", "v34", "v33", "v32", "v31", "v30", "v29", "v28"],
    ]);
    assert.deepEqual(card.more, { key: "logCardAndMore", values: { count: "27" } });
    // The title counts them all.
    assert.deepEqual(card.title, { key: "logCardTags", values: { count: "39" } });
  });

  it("says no more where all of them are listed", () => {
    assert.equal(countCard(tags(12)).more, null);
    assert.deepEqual(countCard(tags(13)).more, { key: "logCardAndMore", values: { count: "1" } });
  });

  it("takes the first of the row before it groups them, and keeps the title and the groups of all of them", () => {
    const left = [local("a"), local("b"), tag("v1")];

    const card = countCard(left, 2);

    // Of several kinds, though only branches are listed.
    assert.equal(card.title.key, "logCardRefs");
    assert.deepEqual(card.groups.map(({ heading }) => heading), ["logCardBranchesHeading"]);
    assert.deepEqual(card.more, { key: "logCardAndMore", values: { count: "1" } });
  });
});

describe("the card of a bullet", () => {
  const keys = (shown: ShownLabel) => bulletNote(shown).map(({ key }) => key);

  it("says what the ref is", () => {
    assert.deepEqual(keys(local("main")), ["logCardBranch"]);
    assert.deepEqual(keys(remote("origin/main")), ["logCardRemoteBranch"]);
    assert.deepEqual(keys(tag("v1")), ["logCardTag"]);
  });

  it("says where HEAD is and the remote branch that shows in the bullet, in this order", () => {
    assert.deepEqual(bulletNote(local("main", { head: true, upstream: "origin/trunk" })), [
      { key: "logCardBranch", values: {} },
      { key: "logCardHeadIsHere", values: {} },
      { key: "logCardAlso", values: { upstream: "origin/trunk" } },
    ]);
  });

  it("says of a detached HEAD only that HEAD is there, as it is no branch and no tag", () => {
    assert.deepEqual(keys(ref("HEAD", "head", { head: true })), ["logCardHeadIsHere"]);
  });
});
