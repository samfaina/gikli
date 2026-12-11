// Tests of which files a commit from the Changes view takes: the files ticked in the rows of its Changelists and its
// Unversioned Files (#212).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Change, ChangeGroup, ChangeSet, Changelist } from "./core.ts";
import { createCommitTicks } from "./commit-ticks.ts";

const group = (paths: string[]): ChangeGroup => {
  const changes: Change[] = paths.map((path) => ({ path, status: "modified", originalPath: null, conflict: null, submodule: null }));
  return { changes, nodes: changes.map((change) => ({ kind: "file", ...change })) };
};

const list = (id: string, paths: string[], active = false): Changelist => ({
  id,
  name: id,
  description: null,
  comment: null,
  active,
  group: group(paths),
});

/** The changes of a Repository with `changelists` and the Unversioned Files at `unversioned`. */
const changeSet = (changelists: Changelist[], unversioned: string[] = []): ChangeSet =>
  ({
    changes: [],
    conflicts: group([]),
    changelists,
    unversionedFiles: group(unversioned),
    ignoredFiles: group([]),
    staging: null,
  }) as unknown as ChangeSet;

describe("which files a commit takes", () => {
  it("ticks the Active changelist to begin with, and nothing else", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", ["a.txt", "b.txt"], true), list("other", ["c.txt"])], ["new.txt"]));
    assert.deepEqual(ticks.paths(), ["a.txt", "b.txt"]);
  });

  it("keeps a file the user unticked unticked when the changes are read again", () => {
    const ticks = createCommitTicks();
    const read = changeSet([list("default", ["a.txt", "b.txt"], true)]);
    ticks.drawn(read);
    ticks.set(["a.txt"], false);
    ticks.drawn(read);
    assert.deepEqual(ticks.paths(), ["b.txt"]);
  });

  it("ticks a file that comes into the Active changelist, and unticks one that leaves it", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", ["a.txt", "b.txt"], true), list("other", [])]));
    ticks.drawn(changeSet([list("default", ["a.txt", "c.txt"], true), list("other", ["b.txt"])]));
    assert.deepEqual(ticks.paths(), ["a.txt", "c.txt"]);
  });

  it("keeps the ticks of files outside the Active changelist", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", ["a.txt"], true), list("other", ["b.txt"])], ["new.txt"]));
    ticks.set(["b.txt", "new.txt"], true);
    ticks.drawn(changeSet([list("default", ["a.txt"], true), list("other", ["b.txt"])], ["new.txt"]));
    assert.deepEqual(ticks.paths(), ["a.txt", "b.txt", "new.txt"]);
  });

  it("forgets a ticked file that is no longer listed, so it is not ticked when it comes back", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", [], true)], ["new.txt"]));
    ticks.set(["new.txt"], true);
    ticks.drawn(changeSet([list("default", [], true)]));
    ticks.drawn(changeSet([list("default", [], true)], ["new.txt"]));
    assert.deepEqual(ticks.paths(), []);
  });

  it("starts again from the Active changelist when another becomes active", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", ["a.txt"], true), list("other", ["b.txt"])], ["new.txt"]));
    ticks.set(["new.txt"], true);
    ticks.drawn(changeSet([list("default", ["a.txt"]), list("other", ["b.txt"], true)], ["new.txt"]));
    assert.deepEqual(ticks.paths(), ["b.txt"]);
  });

  it("ticks only the files a revert changed, of those listed", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", ["a.txt", "b.txt"], true)], ["new.txt"]));
    ticks.only(["b.txt", "gone.txt"]);
    assert.deepEqual(ticks.paths(), ["b.txt"]);
  });

  it("says whether a group of files is ticked in all, in some or in none", () => {
    const ticks = createCommitTicks();
    ticks.drawn(changeSet([list("default", ["a.txt", "b.txt"], true)], ["new.txt"]));
    assert.equal(ticks.stateOf(["a.txt", "b.txt"]), "all");
    assert.equal(ticks.stateOf(["a.txt", "new.txt"]), "some");
    assert.equal(ticks.stateOf(["new.txt"]), "none");
    assert.equal(ticks.stateOf([]), "none");
  });
});
