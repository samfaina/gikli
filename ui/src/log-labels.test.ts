// Tests of how the Log labels a commit with its references: HEAD folded into the bullet of its branch (#213), a remote
// branch into that of the local branch that follows it, and the order they show in (#553).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CurrentBranch, RefLabel } from "./core.ts";
import { shownLabels, type ShownLabel } from "./log-labels.ts";

const head: RefLabel = { name: "HEAD", kind: "head" };
const local = (name: string): RefLabel => ({ name, kind: "local" });
const remote = (name: string): RefLabel => ({ name, kind: "remote" });
const tag = (name: string): RefLabel => ({ name, kind: "tag" });
const onBranch = (name: string): CurrentBranch => ({ kind: "branch", name, upstream: null });
const bullet = (label: RefLabel, more: Partial<ShownLabel> = {}): ShownLabel => ({ label, head: false, upstream: null, ...more });

describe("the bullets of a commit in the Log", () => {
  it("folds HEAD into the bullet of the branch it is on, which comes first", () => {
    // The core sorts by kind, then name: HEAD, then the local branches.
    const labels = [head, local("feature"), local("main"), remote("origin/main")];

    assert.deepEqual(shownLabels(labels, onBranch("main")), [
      bullet(local("main"), { head: true }),
      bullet(local("feature")),
      bullet(remote("origin/main")),
    ]);
  });

  it("marks no branch as HEAD on a commit HEAD is not on", () => {
    // The branches were read after HEAD moved off the commit the log still shows it on.
    assert.deepEqual(shownLabels([local("main")], onBranch("main")), [bullet(local("main"))]);
  });

  it("keeps HEAD as a bullet of its own, the first, when it is on no branch of the commit", () => {
    const labels = [head, local("feature"), tag("v1")];
    const expected = [bullet(head, { head: true }), bullet(tag("v1")), bullet(local("feature"))];

    // Detached on a commit a branch also points at.
    assert.deepEqual(shownLabels(labels, { kind: "detached", hash: "abc" }), expected);
    // Before the branches are read.
    assert.deepEqual(shownLabels(labels, null), expected);
    // On a branch the log has not read on this commit yet.
    assert.deepEqual(shownLabels(labels, onBranch("main")), expected);
  });

  it("puts HEAD's first, then one tag, the local branches, the remote ones and the other tags", () => {
    // The core gives the tags by version, the highest first.
    const labels = [head, local("feature"), local("main"), remote("origin/next"), tag("v2"), tag("v1")];

    assert.deepEqual(shownLabels(labels, onBranch("main")), [
      bullet(local("main"), { head: true }),
      bullet(tag("v2")),
      bullet(local("feature")),
      bullet(remote("origin/next")),
      bullet(tag("v1")),
    ]);
  });

  it("puts a tag before the branches of a commit HEAD is not on", () => {
    const labels = [local("feature"), remote("origin/next"), tag("v2"), tag("v1")];

    assert.deepEqual(shownLabels(labels, onBranch("main")), [
      bullet(tag("v2")),
      bullet(local("feature")),
      bullet(remote("origin/next")),
      bullet(tag("v1")),
    ]);
  });

  it("gives a remote branch no bullet of its own beside the local branch that follows it", () => {
    const labels = [head, local("main"), remote("origin/main"), remote("upstream/main")];

    assert.deepEqual(shownLabels(labels, onBranch("main"), { main: "origin/main" }), [
      bullet(local("main"), { head: true, upstream: "origin/main" }),
      bullet(remote("upstream/main")),
    ]);
  });

  it("folds by the upstream and not by the name, also into two branches that follow the same one", () => {
    const labels = [local("twin"), local("work"), remote("origin/trunk"), remote("origin/work")];

    assert.deepEqual(shownLabels(labels, null, { twin: "origin/trunk", work: "origin/trunk" }), [
      bullet(local("twin"), { upstream: "origin/trunk" }),
      bullet(local("work"), { upstream: "origin/trunk" }),
      bullet(remote("origin/work")),
    ]);
  });
});
