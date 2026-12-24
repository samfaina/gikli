// Tests of the question Abort asks first: what it says is lost, and when it closes without aborting anything.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { OperationAction, OperationInProgress, OperationKind } from "./core.ts";
import { abortQuestionHolds, abortQuestionTitle, lostByAborting } from "./abort-question.ts";
import { en } from "./strings/en.ts";

const KINDS: OperationKind[] = ["merge", "rebase", "revert", "cherryPick"];

function half(kind: OperationKind, actions: OperationAction[] = ["resolve", "abort"]): OperationInProgress {
  return { kind, actions, source: "other", target: "main", step: null };
}

describe("what aborting throws away", () => {
  it("is the conflicts resolved so far for a merge, which applies no commit before it stops", () => {
    assert.equal(lostByAborting("merge"), "abortQuestionLostMerge");
    assert.doesNotMatch(en.abortQuestionLostMerge, /commits/);
  });

  it("is the commits already applied too for a sequence of commits", () => {
    for (const kind of ["rebase", "revert", "cherryPick"] as const) {
      assert.equal(lostByAborting(kind), "abortQuestionLostCommits");
    }
    assert.match(en.abortQuestionLostCommits, /already applied/);
  });

  it("always speaks of the conflicts resolved so far", () => {
    for (const kind of KINDS) {
      assert.match(en[lostByAborting(kind)], /conflicts you resolved/);
    }
  });
});

describe("the title of the question", () => {
  it("names no Repository where the Project holds only one", () => {
    assert.equal(abortQuestionTitle(null), "abortQuestionTitle");
    assert.doesNotMatch(en.abortQuestionTitle, /\{repository\}/);
  });

  it("names the Repository where the Project holds several", () => {
    assert.equal(abortQuestionTitle("api"), "abortQuestionTitleIn");
    assert.match(en.abortQuestionTitleIn, /\{repository\}/);
  });
});

describe("the question while it is open", () => {
  it("holds while the same kind of operation is still half done, in conflict or not", () => {
    for (const kind of KINDS) {
      assert.equal(abortQuestionHolds(kind, half(kind)), true);
      assert.equal(abortQuestionHolds(kind, half(kind, ["continue", "skip", "abort"])), true);
    }
  });

  it("closes once the operation ended, as from a terminal, so that nothing is aborted", () => {
    for (const kind of KINDS) {
      assert.equal(abortQuestionHolds(kind, null), false);
    }
  });

  it("closes when another kind of operation took its place", () => {
    assert.equal(abortQuestionHolds("merge", half("rebase")), false);
    assert.equal(abortQuestionHolds("cherryPick", half("revert")), false);
  });
});
