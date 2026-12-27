// Tests of what the Log answers of the commits on screen, as its commit menu asks, also while the log is read again (#545).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLogRows } from "./log-rows.ts";

/** A row of the log, with what the commit menu goes by. */
interface CommitRow {
  hash: string;
  parents: string[];
  onCurrentBranch: boolean;
}

const isMerge = (row: CommitRow): boolean => row.parents.length > 1;
const isOnCurrentBranch = (row: CommitRow): boolean => row.onCurrentBranch;

/** On the current branch, newest first: a merge, the commit it brought in and the one both start from. */
const MERGE: CommitRow = { hash: "merge", parents: ["base", "side"], onCurrentBranch: true };
const SIDE: CommitRow = { hash: "side", parents: ["base"], onCurrentBranch: true };
const BASE: CommitRow = { hash: "base", parents: [], onCurrentBranch: true };
/** Two commits of another branch. */
const OTHER: CommitRow = { hash: "other", parents: ["older"], onCurrentBranch: false };
const OLDER: CommitRow = { hash: "older", parents: ["base"], onCurrentBranch: false };

/** The rows of a log that was read and drawn with `rows`. */
function drawnWith(...rows: CommitRow[]) {
  const log = createLogRows<CommitRow>();
  log.startOver();
  log.add(rows);
  log.drawn();
  return log;
}

describe("the commits of the log while it is read again", () => {
  it("still says which commits on screen are merges, until the new rows are drawn", () => {
    const log = drawnWith(MERGE, SIDE, BASE);

    log.startOver();
    assert.equal(log.areOnScreen(["merge"], isMerge), true);
    assert.equal(log.areOnScreen(["side"], isMerge), false);

    // The merge is gone from the new read, as when its branch was deleted.
    log.add([BASE]);
    assert.equal(log.areOnScreen(["merge"], isMerge), true, "still on screen");
    log.drawn();
    assert.equal(log.areOnScreen(["merge"], isMerge), false);
  });

  it("answers of several commits on screen the same before, during and after the read", () => {
    const log = drawnWith(OTHER, OLDER, MERGE, SIDE, BASE);
    const answersAsDrawn = (when: string) => {
      assert.equal(log.areOnScreen(["side", "base"], isOnCurrentBranch), true, `every one is, ${when}`);
      assert.equal(log.areOnScreen(["side", "other"], isOnCurrentBranch), false, `one is not, ${when}`);
      assert.equal(log.areOnScreen(["side", "gone"], isOnCurrentBranch), false, `one is not on screen, ${when}`);
    };

    answersAsDrawn("before the read");
    log.startOver();
    answersAsDrawn("during the read");
    log.add([OTHER, OLDER, MERGE, SIDE, BASE]);
    log.drawn();
    answersAsDrawn("after the read");
  });

  it("still gives the selected commits on screen, newest first, however the user selected them", () => {
    const log = drawnWith(OTHER, OLDER, MERGE, SIDE, BASE);
    const selection = new Set(["older", "gone", "other"]);

    log.startOver();
    assert.deepEqual(log.selected(selection), ["other", "older"]);

    // The new read leaves one of them out.
    log.add([OLDER, BASE]);
    log.drawn();
    assert.deepEqual(log.selected(selection), ["older"]);
  });

  it("takes the commits of a later page as read at once, and as on screen once they are drawn", () => {
    const log = drawnWith(OTHER);

    log.add([OLDER, MERGE]);
    assert.equal(log.hasRead("merge"), true);
    assert.deepEqual(log.selected(new Set(["merge", "other"])), ["other"]);

    log.drawn();
    assert.deepEqual(log.selected(new Set(["merge", "other"])), ["other", "merge"]);
  });

  it("forgets the commits on screen as it is cleared, so that none of one Repository is acted on in the next", () => {
    const log = drawnWith(OTHER, BASE);

    log.clear();

    assert.equal(log.hasRead("other"), false);
    assert.equal(log.areOnScreen(["other"], () => true), false);
    assert.deepEqual(log.selected(new Set(["other"])), []);
  });
});
