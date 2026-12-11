// Tests of how the Log labels a commit with its references: HEAD folded into the bullet of its branch (#213).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CurrentBranch, RefLabel } from "./core.ts";
import { shownLabels } from "./log-labels.ts";

const head: RefLabel = { name: "HEAD", kind: "head" };
const local = (name: string): RefLabel => ({ name, kind: "local" });
const remote = (name: string): RefLabel => ({ name, kind: "remote" });
const tag = (name: string): RefLabel => ({ name, kind: "tag" });
const onBranch = (name: string): CurrentBranch => ({ kind: "branch", name, upstream: null });

describe("the bullets of a commit in the Log", () => {
  it("folds HEAD into the bullet of the branch it is on, which comes first", () => {
    // The core sorts by kind, then name: HEAD, then the local branches.
    const labels = [head, local("feature"), local("main"), remote("origin/main")];

    assert.deepEqual(shownLabels(labels, onBranch("main")), [
      { label: local("main"), head: true },
      { label: local("feature"), head: false },
      { label: remote("origin/main"), head: false },
    ]);
  });

  it("marks no branch as HEAD on a commit HEAD is not on", () => {
    // The branches were read after HEAD moved off the commit the log still shows it on.
    assert.deepEqual(shownLabels([local("main"), tag("v1")], onBranch("main")), [
      { label: local("main"), head: false },
      { label: tag("v1"), head: false },
    ]);
  });

  it("keeps HEAD as a bullet of its own when it is on no branch of the commit", () => {
    const labels = [head, local("feature"), tag("v1")];
    const expected = [
      { label: head, head: true },
      { label: local("feature"), head: false },
      { label: tag("v1"), head: false },
    ];

    // Detached on a commit a branch also points at.
    assert.deepEqual(shownLabels(labels, { kind: "detached", hash: "abc" }), expected);
    // Before the branches are read.
    assert.deepEqual(shownLabels(labels, null), expected);
    // On a branch the log has not read on this commit yet.
    assert.deepEqual(shownLabels(labels, onBranch("main")), expected);
  });
});
