// Tests of the commits the Log draws and the user selects among while it is read again (#545, #583): those on screen stay
// until the first page of the new read comes, and for the same question the first commit in view keeps its place.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLogRows, findInReads, goToOnceRead, questionOf, readToPlace, type ReadToPlace } from "./log-rows.ts";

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

const hashes = (rows: readonly CommitRow[]): string[] => rows.map((row) => row.hash);

/** The rows of a log that was read with `rows`, its first page. */
function readWith(...rows: CommitRow[]) {
  const log = createLogRows<CommitRow>();
  log.startOver();
  log.add(rows);
  return log;
}

describe("the commits of the log while it is read again", () => {
  it("keeps the commits on screen from the start of a read until its first page comes, which replaces them at once", () => {
    const log = readWith(MERGE, SIDE, BASE);

    log.startOver();
    assert.deepEqual(hashes(log.onScreen), ["merge", "side", "base"]);
    assert.deepEqual(hashes(log.read), [], "the new read has brought none yet");
    assert.equal(log.hasRead("merge"), false);

    log.add([OTHER, BASE]);
    assert.deepEqual(hashes(log.onScreen), ["other", "base"]);
    assert.deepEqual(hashes(log.read), ["other", "base"]);
  });

  it("puts the later pages of a read after its first", () => {
    const log = readWith(OTHER);

    log.add([OLDER, MERGE]);

    assert.deepEqual(hashes(log.onScreen), ["other", "older", "merge"]);
    assert.equal(log.hasRead("merge"), true);
  });

  it("takes the commits off the screen when the first page of the new read has none", () => {
    const log = readWith(OTHER, BASE);

    log.startOver();
    log.add([]);

    assert.deepEqual(log.onScreen, []);
  });

  it("keeps them after a read that failed, which brought nothing, and through the next one", () => {
    const log = readWith(MERGE, SIDE, BASE);

    // The read that fails starts and brings no page.
    log.startOver();
    assert.deepEqual(hashes(log.onScreen), ["merge", "side", "base"]);

    log.startOver();
    assert.deepEqual(hashes(log.onScreen), ["merge", "side", "base"]);
  });

  it("shows the commits of the read that overtook another, and never those of the one overtaken", () => {
    const log = readWith(MERGE, SIDE, BASE);

    log.startOver();
    log.startOver();
    assert.deepEqual(hashes(log.onScreen), ["merge", "side", "base"]);

    log.add([OTHER]);
    assert.deepEqual(hashes(log.onScreen), ["other"]);
  });

  it("still says which commits on screen are merges, until the first page of the new read comes", () => {
    const log = readWith(MERGE, SIDE, BASE);

    log.startOver();
    assert.equal(log.areOnScreen(["merge"], isMerge), true);
    assert.equal(log.areOnScreen(["side"], isMerge), false);

    // The merge is gone from the new read, as when its branch was deleted.
    log.add([BASE]);
    assert.equal(log.areOnScreen(["merge"], isMerge), false);
  });

  it("answers of several commits on screen the same before, during and after the read", () => {
    const log = readWith(OTHER, OLDER, MERGE, SIDE, BASE);
    const answersAsRead = (when: string) => {
      assert.equal(log.areOnScreen(["side", "base"], isOnCurrentBranch), true, `every one is, ${when}`);
      assert.equal(log.areOnScreen(["side", "other"], isOnCurrentBranch), false, `one is not, ${when}`);
      assert.equal(log.areOnScreen(["side", "gone"], isOnCurrentBranch), false, `one is not on screen, ${when}`);
    };

    answersAsRead("before the read");
    log.startOver();
    answersAsRead("during the read");
    log.add([OTHER, OLDER, MERGE, SIDE, BASE]);
    answersAsRead("after the read");
  });

  it("still gives the selected commits on screen, newest first, however the user selected them", () => {
    const log = readWith(OTHER, OLDER, MERGE, SIDE, BASE);
    const selection = new Set(["older", "gone", "other"]);

    log.startOver();
    assert.deepEqual(log.selected(selection), ["other", "older"]);

    // The new read leaves one of them out.
    log.add([OLDER, BASE]);
    assert.deepEqual(log.selected(selection), ["older"]);
  });

  it("forgets the commits on screen as it is cleared, so that none of one Repository is acted on in the next", () => {
    const log = readWith(OTHER, BASE);

    log.clear();

    assert.deepEqual(log.onScreen, []);
    assert.equal(log.hasRead("other"), false);
    assert.equal(log.areOnScreen(["other"], () => true), false);
    assert.deepEqual(log.selected(new Set(["other"])), []);
  });
});

describe("the commits in view that a new read keeps the place by", () => {
  const asked = questionOf({ branches: [], text: null });
  const search = { text: "fix", regex: false, matchCase: false };
  const searched = questionOf({ branches: [], text: search });

  /** A log read for every commit. */
  function read() {
    const log = createLogRows<CommitRow>();
    log.startOver();
    log.add([OTHER, OLDER, MERGE, SIDE, BASE], asked);
    return log;
  }

  it("are those in view, from the first whose row at the top shows more than its end", () => {
    // A list of 20 px rows, scrolled into the second row, three rows high.
    assert.deepEqual(read().inView(asked, { scrolled: 25, height: 60, rowHeight: 20 }), ["older", "merge", "side"]);
  });

  it("are none in a list at its top, which stays there and shows the new commits", () => {
    assert.deepEqual(read().inView(asked, { scrolled: 0, height: 60, rowHeight: 20 }), []);
  });

  it("are none for another question than the rows on screen answer, whose list goes to its top", () => {
    const picked = questionOf({ branches: [{ kind: "local", name: "main" }], text: null });

    for (const other of [searched, picked]) {
      assert.deepEqual(read().inView(other, { scrolled: 25, height: 60, rowHeight: 20 }), [], other);
    }
    assert.notEqual(searched, questionOf({ branches: [], text: { ...search, regex: true } }));
    assert.notEqual(searched, questionOf({ branches: [], text: { ...search, matchCase: true } }));
  });

  it("go by the question of the rows on screen, not that of a read whose first page has not come", () => {
    const log = read();

    // The user searches, and a read of the same search overtakes it before it answers.
    log.startOver();
    log.startOver();

    assert.deepEqual(log.inView(searched, { scrolled: 25, height: 20, rowHeight: 20 }), []);
    assert.deepEqual(log.inView(asked, { scrolled: 25, height: 20, rowHeight: 20 }), ["older"]);
  });
});

/** A read of the pages of the commits named, which keeps what is asked of it. */
function reading(pages: string[][], { gone = [] as string[], overtakenAfter = Infinity } = {}) {
  const asked = { pages: 0, gone: [] as string[] };
  return {
    asked,
    page: async (after: number | null) => {
      const index = after ?? 0;
      assert.equal(index, asked.pages, "each page goes on from the one before");
      asked.pages += 1;
      return { rows: pages[index]!.map((hash) => ({ hash })), next: index + 1 < pages.length ? index + 1 : null };
    },
    isGone: async (hash: string) => {
      asked.gone.push(hash);
      return gone.includes(hash);
    },
    overtaken: () => asked.pages >= overtakenAfter,
  };
}

describe("the place a new read keeps", () => {
  const kept = async (read: ReadToPlace<{ hash: string }, number>) => {
    const { rows, last, place } = await readToPlace(read);
    return { rows: rows.map((row) => row.hash), next: last.next, place };
  };

  it("is that of the first commit in view, at the height it had, with the new commits above it", async () => {
    const read = reading([["new", "a", "b", "c"], ["d"]]);

    const result = await kept({ ...read, place: () => ({ hashes: ["b", "c"], offset: -8 }) });

    assert.deepEqual(result, { rows: ["new", "a", "b", "c"], next: 1, place: { hash: "b", offset: -8 } });
    assert.deepEqual(read.asked, { pages: 1, gone: [] }, "one page, and nothing asked of a commit it brought");
  });

  it("reads as many pages as it takes to have that commit", async () => {
    const read = reading([["new", "a"], ["b"], ["c", "d"], ["e"]]);

    const result = await kept({ ...read, place: () => ({ hashes: ["c"], offset: 4 }) });

    assert.deepEqual(result, { rows: ["new", "a", "b", "c", "d"], next: 3, place: { hash: "c", offset: 4 } });
    assert.deepEqual(read.asked.gone, ["c"], "asked once whether it can come, before reading on for it");
  });

  it("passes to the next commit in view that is still there when that one is gone, which takes its place", async () => {
    // As after a rebase of "a" and "b": they are not read for through the whole history.
    const read = reading([["a2", "b2", "c"], ["d"]], { gone: ["a", "b"] });

    const result = await kept({ ...read, place: () => ({ hashes: ["a", "b", "c", "d"], offset: -8 }) });

    assert.deepEqual(result, { rows: ["a2", "b2", "c"], next: 1, place: { hash: "c", offset: -8 } });
    assert.equal(read.asked.pages, 1);
  });

  it("asks about the rest of those in view at once when one is gone, as after a rebase of many", async () => {
    const read = reading([["x", "c"], ["z"]]);
    let under = 0;
    let most = 0;
    const isGone = async (hash: string) => {
      under += 1;
      most = Math.max(most, under);
      await Promise.resolve();
      under -= 1;
      return hash !== "c";
    };

    const result = await kept({ ...read, isGone, place: () => ({ hashes: ["a", "b", "d", "e", "c"], offset: 4 }) });

    assert.deepEqual(result.place, { hash: "c", offset: 4 });
    assert.equal(most, 3, "the three after the first, together, and not the one the read brought");
  });

  it("passes on too from a commit the read does not bring to its end", async () => {
    const result = await kept({ ...reading([["x"], ["c"]]), place: () => ({ hashes: ["a", "c"], offset: 4 }) });

    assert.deepEqual(result, { rows: ["x", "c"], next: null, place: { hash: "c", offset: 4 } });
  });

  it("is the top when no commit in view is still there", async () => {
    const read = reading([["x", "y"], ["z"]], { gone: ["a", "b"] });

    const result = await kept({ ...read, place: () => ({ hashes: ["a", "b"], offset: 4 }) });

    assert.deepEqual(result, { rows: ["x", "y"], next: 1, place: null });
    assert.equal(read.asked.pages, 1);
  });

  it("is the top, with the first page alone, when no commit is to keep it", async () => {
    const result = await kept({ ...reading([["x"], ["y"]]), place: () => ({ hashes: [], offset: 0 }) });

    assert.deepEqual(result, { rows: ["x"], next: 1, place: null });
  });

  it("goes by where the list is when a page comes, as the user can scroll it while the log is read", async () => {
    const read = reading([["a"], ["b"], ["c"]]);
    // The user scrolls on while the second page is read.
    const place = () => (read.asked.pages < 2 ? { hashes: ["b"], offset: 4 } : { hashes: ["a"], offset: -20 });

    const result = await kept({ ...read, place });

    assert.deepEqual(result, { rows: ["a", "b"], next: 2, place: { hash: "a", offset: -20 } });
  });

  it("reads no further once another read overtook it, and leaves its cursor to be ended", async () => {
    const read = reading([["x"], ["y"], ["z"]], { overtakenAfter: 2 });

    const result = await kept({ ...read, place: () => ({ hashes: ["z"], offset: 4 }) });

    assert.deepEqual(result, { rows: ["x", "y"], next: 2, place: null });
  });
});

describe("looking for a commit further down the log", () => {
  /** Reads that end as `ends` says: each brings the log, or fails, or is overtaken by another. */
  function reads(ends: ("page" | "failed" | "overtaken" | "asked anew")[], foundAfter: number) {
    let ended = 0;
    let started = 0;
    let asked = "every commit";
    return {
      index: () => (ended >= foundAfter ? 7 : -1),
      read: () => {
        const end = ends[ended];
        if (end === undefined) {
          return null;
        }
        started += 1;
        return Promise.resolve().then(() => {
          ended += 1;
          started += end === "overtaken" || end === "asked anew" ? 1 : 0;
          asked = end === "asked anew" ? "a search" : asked;
          return end === "page";
        });
      },
      started: () => started,
      asked: () => asked,
    };
  }

  it("reads pages until it comes", async () => {
    assert.equal(await findInReads(reads(["page", "page", "page"], 2)), 7);
  });

  it("is not there once none is left to read, or a read failed", async () => {
    assert.equal(await findInReads(reads(["page"], 2)), -1);
    assert.equal(await findInReads(reads(["failed", "page"], 2)), -1);
  });

  it("goes on with the read that overtook the one it waited for, as a refresh does", async () => {
    assert.equal(await findInReads(reads(["overtaken", "page"], 2)), 7);
  });

  it("stops once the log is asked something else, as another search, and leaves the list of that one be", async () => {
    // The read of the search has the commit too, which the user no longer looks for.
    assert.equal(await findInReads(reads(["asked anew", "page"], 1)), -1);
  });
});

describe("going to a commit the log shows", () => {
  /** A Go to, and what it did in its order. */
  function going({ reading = false, there = true, unread = false, leftMeanwhile = false } = {}) {
    const done: string[] = [];
    return {
      done,
      reading: () => reading,
      find: async () => {
        done.push("wait for the read");
        return there ? 3 : -1;
      },
      left: () => leftMeanwhile,
      select: async () => {
        done.push("select");
        return there;
      },
      unread: () => unread,
    };
  }

  it("selects it once the read under way brought it, as that of a search takes the list to its top", async () => {
    const sought = going({ reading: true });

    assert.equal(await goToOnceRead(sought), "selected");
    assert.deepEqual(sought.done, ["wait for the read", "select"]);
  });

  it("selects it at once with no read under way", async () => {
    const sought = going();

    assert.equal(await goToOnceRead(sought), "selected");
    assert.deepEqual(sought.done, ["select"]);
  });

  it("selects nothing when the log is asked something else while it waits", async () => {
    const sought = going({ reading: true, leftMeanwhile: true });

    assert.equal(await goToOnceRead(sought), "left");
    assert.deepEqual(sought.done, ["wait for the read"]);
  });

  it("says the log does not show it when the read does not have it", async () => {
    assert.equal(await goToOnceRead(going({ there: false })), "not shown");
  });

  it("does not say so after a read that failed, as the commit is one that could not be read", async () => {
    assert.equal(await goToOnceRead(going({ there: false, unread: true })), "unread");
  });
});
